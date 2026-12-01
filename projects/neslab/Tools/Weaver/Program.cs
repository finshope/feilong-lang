using System.Runtime.InteropServices;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using static Microsoft.CodeAnalysis.CSharp.SyntaxFactory;

// 只接受肥龙语编译器交付的后端输入目录，逐个物理文件划域后输出可编译的独立 C# 文件。
if (args.Length != 2) throw new ArgumentException("Weaver <输入目录> <输出目录>");
var sourceDir=Path.GetFullPath(args[0]); var destDir=Path.GetFullPath(args[1]);
if(sourceDir.Equals(destDir,StringComparison.OrdinalIgnoreCase))throw new ArgumentException("输入输出目录不能相同");
var paths=Directory.GetFiles(sourceDir,"*.cs",SearchOption.AllDirectories).Order(StringComparer.Ordinal).ToArray();
if(paths.Length==0)throw new ArgumentException("目录没有托管后端输入");
var parse=new CSharpParseOptions(LanguageVersion.Preview);
var trees=paths.Select(p=>CSharpSyntaxTree.ParseText(File.ReadAllText(p),parse,p)).ToArray();
var usings=CSharpSyntaxTree.ParseText("global using System;global using System.IO;global using System.Linq;global using System.Drawing;global using System.Collections.Generic;global using System.Threading;global using System.Threading.Tasks;global using System.Windows.Forms;",parse);
var references=((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!).Split(Path.PathSeparator)
    .DistinctBy(p=>Path.GetFileNameWithoutExtension(p),StringComparer.OrdinalIgnoreCase).ToDictionary(p=>Path.GetFileNameWithoutExtension(p)!, x=>x,StringComparer.OrdinalIgnoreCase);
var runtime=new DirectoryInfo(RuntimeEnvironment.GetRuntimeDirectory());
var desktop=Path.Combine(runtime.Parent!.Parent!.FullName,"Microsoft.WindowsDesktop.App",runtime.Name);
if(Directory.Exists(desktop))
    foreach(var file in Directory.GetFiles(desktop,"*.dll")) {
        using var stream=File.OpenRead(file);
        using var pe=new System.Reflection.PortableExecutable.PEReader(stream);
        if(pe.HasMetadata)references[Path.GetFileNameWithoutExtension(file)]=file;
    }
var assembly=CSharpCompilation.Create("FeilongWovenAnalysis",trees.Append(usings),references.Values.Select(f=>MetadataReference.CreateFromFile(f)),
    new CSharpCompilationOptions(OutputKind.ConsoleApplication,allowUnsafe:true,nullableContextOptions:NullableContextOptions.Enable));
var domains=trees.Select((t,i)=>(t,i)).ToDictionary(p=>(SyntaxTree)p.t,p=>p.i+1);
// 只静态确认直接分配的 readonly 数组。扫描所有构造/分部文件中的重赋、ref/out 或解构写入。
var localArrays=new HashSet<ISymbol>(SymbolEqualityComparer.Default);
var models=trees.ToDictionary(t=>t,t=>assembly.GetSemanticModel(t));
static bool Fresh(ExpressionSyntax? e)=>e is ArrayCreationExpressionSyntax or ImplicitArrayCreationExpressionSyntax or CollectionExpressionSyntax;
foreach(var (tree,sem) in models){
    foreach(var v in tree.GetRoot().DescendantNodes().OfType<VariableDeclaratorSyntax>())
        if(Fresh(v.Initializer?.Value)&&sem.GetDeclaredSymbol(v) is IFieldSymbol {IsReadOnly:true,Type:IArrayTypeSymbol} f)localArrays.Add(f);
    foreach(var p in tree.GetRoot().DescendantNodes().OfType<PropertyDeclarationSyntax>())
        if(Fresh(p.Initializer?.Value)&&sem.GetDeclaredSymbol(p) is IPropertySymbol {IsVirtual:false,IsOverride:false,SetMethod:null,Type:IArrayTypeSymbol} prop)localArrays.Add(prop);
}
foreach(var (tree,sem) in models){
    void Reassigned(ExpressionSyntax target){
        if(target is TupleExpressionSyntax t){foreach(var a in t.Arguments)Reassigned(a.Expression);return;}
        if(target is ParenthesizedExpressionSyntax p){Reassigned(p.Expression);return;}
        if(target is IdentifierNameSyntax or MemberAccessExpressionSyntax && sem.GetSymbolInfo(target).Symbol is ISymbol symbol)localArrays.Remove(symbol);
    }
    foreach(var n in tree.GetRoot().DescendantNodes()){
        if(n is AssignmentExpressionSyntax assign)Reassigned(assign.Left);
        if(n is ArgumentSyntax arg&&(arg.RefKindKeyword.IsKind(SyntaxKind.RefKeyword)||arg.RefKindKeyword.IsKind(SyntaxKind.OutKeyword)))Reassigned(arg.Expression);
        if(n is RefExpressionSyntax alias)Reassigned(alias.Expression);
    }
}
var sites=new List<int>{0}; var owners=new List<int>{0};
Directory.CreateDirectory(destDir);
foreach(var tree in trees) {
    var rewriter=new Gates(models[tree],domains,sites,owners,localArrays);
    var result=rewriter.Visit(tree.GetRoot())!.NormalizeWhitespace();
    var dest=Path.Combine(destDir,Path.GetRelativePath(sourceDir,tree.FilePath));
    Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
    File.WriteAllText(dest,result.ToFullString());
}
File.WriteAllText(Path.Combine(destDir,"__FeilongDomains.g.cs"),"namespace NesLab.FeilongRuntime;internal static class FeilongDomains {internal const int Count="+trees.Length+";internal static readonly int[] Sites=["+string.Join(",",sites)+"];internal static readonly int[] Owners=["+string.Join(",",owners)+"];}");
Console.WriteLine($"托管部门 {trees.Length} · 织入位置 {sites.Count-1}");

/// <summary>以语义绑定后的成员声明文件确认跨域引用；生成的门禁不会被二次访问。</summary>
sealed class Gates(SemanticModel model, Dictionary<SyntaxTree,int> domains,List<int> sites,List<int> owners, HashSet<ISymbol> localArrays):CSharpSyntaxRewriter {
    const string Audit="global::NesLab.FeilongRuntime.NativeAudit";
    readonly int home=domains[model.SyntaxTree];
    readonly HashSet<string> sourceIdentifiers = model.SyntaxTree.GetRoot().DescendantTokens()
        .Where(token => token.IsKind(SyntaxKind.IdentifierToken)).Select(token => token.ValueText).ToHashSet();
    int Site(int owner=0){sites.Add(home);owners.Add(owner==0?home:owner);return sites.Count-1;}
    string Ticket(int owner,int direction=0)=>Audit+".At("+Site(owner)+","+direction+")";
    StatementSyntax Edge()=>ParseStatement(Audit+".Edge("+Site()+");");
    BlockSyntax EdgeBody(StatementSyntax stmt)=>stmt is BlockSyntax block?block.WithStatements(block.Statements.Insert(0,Edge())):Block(Edge(),stmt);
    // 每个同步方法只取一次 TLS。嵌套函数和委托拥有独立线程入口，保留它们各自的现场。
    BlockSyntax BindFrame(BlockSyntax body, int site, out string target, out StatementSyntax? open) {
        var receivers = body.DescendantNodes(n => n is not AnonymousFunctionExpressionSyntax and not LocalFunctionStatementSyntax)
            .OfType<MemberAccessExpressionSyntax>()
            .Where(member => member.Name.Identifier.ValueText is "Edge" or "Branch" or "At")
            .Where(member => member.Expression.ToString() == Audit)
            .Select(member => member.Expression).ToArray();
        if (receivers.Length == 0) {
            target = Audit;
            open = null;
            return body;
        }
        string variable = "__flFrame" + site;
        while (sourceIdentifiers.Contains(variable)) variable += "_";
        target = variable;
        open = ParseStatement("var " + variable + " = " + Audit + ".Open();");
        return body.ReplaceNodes(receivers, (_, _) => IdentifierName(variable));
    }
    BlockSyntax Body(BlockSyntax? block,ExpressionSyntax? expression,bool returns) {
        var site = Site();
        var inner = block ?? Block(returns ? ReturnStatement(expression) : ExpressionStatement(expression!));
        inner = BindFrame(inner, site, out var target, out var open);
        var enter = ParseStatement("using var __flActivation" + site + "=" + target + ".Enter(" + site + ");");
        var statements = inner.Statements.Insert(0, enter);
        if (open != null) statements = statements.Insert(0, open);
        return inner.WithStatements(statements);
    }
    // 原方法保留名字和签名，也接收委托和反射调用。把罕见的跨域入口及其 finally 放进私有冷方法，
    // 同域热调用只读当前线程的激活域。即使直接调用冷方法，它也须先办理 Enter 才能执行正文。
    List<MemberDeclarationSyntax> coldEntries = [];
    public override SyntaxNode? VisitClassDeclaration(ClassDeclarationSyntax n) {
        var outer = coldEntries;
        coldEntries = [];
        var result = (ClassDeclarationSyntax)base.VisitClassDeclaration(n)!;
        result = result.AddMembers(coldEntries.ToArray());
        coldEntries = outer;
        return result;
    }

    // 只拆普通引用类型的私有同步成员。虚派发、引用返回、泛型及有特殊调用约定的签名沿用完整入口。
    static bool CanSplit(MemberDeclarationSyntax source, ISymbol symbol) {
        if(source.Parent is not ClassDeclarationSyntax || symbol.DeclaredAccessibility != Accessibility.Private)
            return false;
        if(source.AttributeLists.Count != 0 || source.Modifiers.Any(t => !t.IsKind(SyntaxKind.PrivateKeyword) && !t.IsKind(SyntaxKind.StaticKeyword)))
            return false;
        return symbol switch {
            IMethodSymbol method => !method.IsGenericMethod && method.RefKind == RefKind.None &&
                method.Parameters.All(p => p.RefKind == RefKind.None && p.GetAttributes().Length == 0),
            IPropertySymbol property => property.RefKind == RefKind.None,
            _ => false
        };
    }

    // 全部边和数据操作留在唯一的正文中。冷入口持有跨域租约，再经原签名触发同域分支。
    BlockSyntax FastBody(ISymbol symbol, TypeSyntax result, ParameterListSyntax parameters,
        SyntaxToken name, BlockSyntax body, bool isProperty, bool returns) {
        int site = Site();
        var cls = symbol.ContainingType!;
        string coldName = "__flEnter" + site;
        while(cls.GetMembers(coldName).Length != 0) coldName += "_";
        string receiver = symbol.IsStatic ? cls.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat) : "this";
        string arguments = "(" + string.Join(", ",parameters.Parameters.Select(p => p.Identifier.Text)) + ")";
        string target = receiver + "." + name.Text + (isProperty ? "" : arguments);
        var call = ParseExpression(target);
        var modifiers = TokenList(Token(SyntaxKind.PrivateKeyword));
        if(symbol.IsStatic) modifiers = modifiers.Add(Token(SyntaxKind.StaticKeyword));
        var entered = ParseStatement("using var __flActivation" + site + " = " + Audit + ".Enter(" + site + ");");
        StatementSyntax dispatch = returns ? ReturnStatement(call) : ExpressionStatement(call);
        coldEntries.Add(MethodDeclaration(result,coldName).WithModifiers(modifiers).WithParameterList(parameters)
            .WithBody(Block(entered,dispatch)));
        var cold = ParseExpression(receiver + "." + coldName + arguments);
        StatementSyntax foreign = returns ? ReturnStatement(cold) : Block(ExpressionStatement(cold),ReturnStatement());
        body = BindFrame(body, site, out var context, out var open);
        var guard = IfStatement(ParseExpression("!" + context + ".IsActiveDomain(" + home + ")"),foreign);
        var statements = body.Statements.Insert(0, guard);
        if (open != null) statements = statements.Insert(0, open);
        return body.WithStatements(statements);
    }

    public override SyntaxNode? VisitMethodDeclaration(MethodDeclarationSyntax n){
        var r=(MethodDeclarationSyntax)base.VisitMethodDeclaration(n)!;
        if(r.Body==null&&r.ExpressionBody==null)return r;
        if(n.Modifiers.Any(SyntaxKind.AsyncKeyword)||n.DescendantNodes().OfType<YieldStatementSyntax>().Any())throw new NotSupportedException("异步或迭代业务须独立调度域："+n.Identifier.ValueText);
        var method = model.GetDeclaredSymbol(n)!;
        bool returns = !method.ReturnsVoid;
        if(CanSplit(n,method)) {
            var expr = r.ExpressionBody?.Expression;
            var body = r.Body ?? Block(returns ? ReturnStatement(expr) : ExpressionStatement(expr!));
            body = FastBody(method,r.ReturnType,r.ParameterList,r.Identifier,body,false,returns);
            return r.WithBody(body).WithExpressionBody(null).WithSemicolonToken(default);
        }
        return r.WithBody(Body(r.Body,r.ExpressionBody?.Expression,returns)).WithExpressionBody(null).WithSemicolonToken(default);
    }
    public override SyntaxNode? VisitConstructorDeclaration(ConstructorDeclarationSyntax n){
        var r=(ConstructorDeclarationSyntax)base.VisitConstructorDeclaration(n)!;
        return r.Body==null&&r.ExpressionBody==null?r:r.WithBody(Body(r.Body,r.ExpressionBody?.Expression,false)).WithExpressionBody(null).WithSemicolonToken(default);
    }
    public override SyntaxNode? VisitAccessorDeclaration(AccessorDeclarationSyntax n){
        var r=(AccessorDeclarationSyntax)base.VisitAccessorDeclaration(n)!;
        return r.Body==null&&r.ExpressionBody==null?r:r.WithBody(Body(r.Body,r.ExpressionBody?.Expression,n.IsKind(SyntaxKind.GetAccessorDeclaration))).WithExpressionBody(null).WithSemicolonToken(default);
    }
    public override SyntaxNode? VisitPropertyDeclaration(PropertyDeclarationSyntax n){
        var r=(PropertyDeclarationSyntax)base.VisitPropertyDeclaration(n)!;
        if(r.ExpressionBody==null)return r;
        var property = model.GetDeclaredSymbol(n)!;
        var expression = r.ExpressionBody.Expression;
        var body = CanSplit(n,property)
            ? FastBody(property,r.Type,ParameterList(),r.Identifier,Block(ReturnStatement(expression)),true,true)
            : Body(null,expression,true);
        var getter=AccessorDeclaration(SyntaxKind.GetAccessorDeclaration).WithBody(body);
        return r.WithAccessorList(AccessorList(SingletonList(getter))).WithExpressionBody(null).WithSemicolonToken(default);
    }
    public override SyntaxNode? VisitLocalFunctionStatement(LocalFunctionStatementSyntax n){
        var r=(LocalFunctionStatementSyntax)base.VisitLocalFunctionStatement(n)!;
        if(r.Body==null&&r.ExpressionBody==null)return r;
        return r.WithBody(Body(r.Body,r.ExpressionBody?.Expression,model.GetDeclaredSymbol(n)?.ReturnsVoid!=true)).WithExpressionBody(null).WithSemicolonToken(default);
    }
    BlockSyntax DelegateBody(AnonymousFunctionExpressionSyntax n,CSharpSyntaxNode body){
        var symbol=(model.GetTypeInfo(n).ConvertedType as INamedTypeSymbol)?.DelegateInvokeMethod;
        if(body is BlockSyntax block)return Body(block,null,false);
        if(symbol==null)throw new NotSupportedException("无法核验回调返回类型："+n);
        return Body(null,(ExpressionSyntax)body,!symbol.ReturnsVoid);
    }
    public override SyntaxNode? VisitSimpleLambdaExpression(SimpleLambdaExpressionSyntax n){
        var r=(SimpleLambdaExpressionSyntax)base.VisitSimpleLambdaExpression(n)!;return r.WithBody(DelegateBody(n,r.Body));}
    public override SyntaxNode? VisitParenthesizedLambdaExpression(ParenthesizedLambdaExpressionSyntax n){
        var r=(ParenthesizedLambdaExpressionSyntax)base.VisitParenthesizedLambdaExpression(n)!;return r.WithBody(DelegateBody(n,r.Body));}
    public override SyntaxNode? VisitAnonymousMethodExpression(AnonymousMethodExpressionSyntax n){
        var r=(AnonymousMethodExpressionSyntax)base.VisitAnonymousMethodExpression(n)!;return r.WithBlock(Body(r.Block,null,false));}
    // 保留条件表达式的目标类型；只有实际选中的分支签发一次通行回执。
    ExpressionSyntax Arm(ExpressionSyntax expression)=>ParenthesizedExpression(ConditionalExpression(
        ParseExpression(Audit+".Branch("+Site()+")"),expression,
        ThrowExpression(ParseExpression("new System.InvalidOperationException()"))));
    public override SyntaxNode? VisitConditionalExpression(ConditionalExpressionSyntax n){
        var r=(ConditionalExpressionSyntax)base.VisitConditionalExpression(n)!;
        if(n.Ancestors().Any(x=>x is AttributeSyntax)||model.GetConstantValue(n).HasValue)return r;
        var natural=model.GetTypeInfo(n).Type??model.GetTypeInfo(n).ConvertedType;
        ExpressionSyntax Keep(ExpressionSyntax old,ExpressionSyntax current){
            if(model.GetConstantValue(old).HasValue && natural?.SpecialType is >=SpecialType.System_SByte and <=SpecialType.System_Decimal)
                return CastExpression(ParseTypeName(natural.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat)),ParenthesizedExpression(current));
            return current;
        }
        return r.WithWhenTrue(Arm(Keep(n.WhenTrue,r.WhenTrue))).WithWhenFalse(Arm(Keep(n.WhenFalse,r.WhenFalse)));
    }
    public override SyntaxNode? VisitSwitchExpressionArm(SwitchExpressionArmSyntax n){
        var r=(SwitchExpressionArmSyntax)base.VisitSwitchExpressionArm(n)!;
        var expr=r.Expression;
        var target=model.GetTypeInfo(n.Parent!).ConvertedType;
        if(model.GetConstantValue(n.Expression).HasValue && target?.SpecialType is >=SpecialType.System_SByte and <= SpecialType.System_Decimal)
            expr=CastExpression(ParseTypeName(target.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat)),ParenthesizedExpression(expr));
        return r.WithExpression(Arm(expr));
    }
    // 普通数组别名跨域后，每次实际元素读写仍按数组实例及下标办理，返回 ref 保持赋值、++ 和 ref 参数语义。
    public override SyntaxNode? VisitElementAccessExpression(ElementAccessExpressionSyntax n){
        var r=(ElementAccessExpressionSyntax)base.VisitElementAccessExpression(n)!;
        if(model.GetTypeInfo(n.Expression).Type is not IArrayTypeSymbol {Rank:1}||r.ArgumentList.Arguments.Count!=1)return r;
        var owner=model.GetSymbolInfo(n.Expression).Symbol;
        if(owner!=null&&localArrays.Contains(owner)&&owner.Locations.Any(x=>x.SourceTree==model.SyntaxTree))return r;
        var arg=n.ArgumentList.Arguments[0];
        var method=model.GetTypeInfo(arg.Expression).Type?.ToDisplayString()=="System.Range"?"Slice":"Cell";
        string policy=method=="Cell"?","+Direction(n):"";
        return ParseExpression(Audit+"."+method+"("+r.Expression.NormalizeWhitespace().ToFullString()+","+r.ArgumentList.Arguments[0].Expression.NormalizeWhitespace().ToFullString()+","+Site()+policy+")");
    }
    ExpressionSyntax ArrayBirth(ExpressionSyntax n,ExpressionSyntax r){
        if(n.Ancestors().Any(x=>x is AttributeSyntax))return r;
        var type=model.GetTypeInfo(n).ConvertedType as IArrayTypeSymbol;
        if(type==null)return r;
        string t=type.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat);
        return ParseExpression(Audit+".Birth<"+t+">("+r.NormalizeWhitespace().ToFullString()+","+Site()+")");
    }
    public override SyntaxNode? VisitArrayCreationExpression(ArrayCreationExpressionSyntax n)=>ArrayBirth(n,(ExpressionSyntax)base.VisitArrayCreationExpression(n)!);
    public override SyntaxNode? VisitImplicitArrayCreationExpression(ImplicitArrayCreationExpressionSyntax n)=>ArrayBirth(n,(ExpressionSyntax)base.VisitImplicitArrayCreationExpression(n)!);
    public override SyntaxNode? VisitCollectionExpression(CollectionExpressionSyntax n)=>ArrayBirth(n,(ExpressionSyntax)base.VisitCollectionExpression(n)!);
    public override SyntaxNode? VisitIfStatement(IfStatementSyntax n){
        var r=(IfStatementSyntax)base.VisitIfStatement(n)!;
        return r.WithStatement(EdgeBody(r.Statement)).WithElse(ElseClause(EdgeBody(r.Else?.Statement??Block())));
    }
    public override SyntaxNode? VisitWhileStatement(WhileStatementSyntax n){
        var r=(WhileStatementSyntax)base.VisitWhileStatement(n)!;return r.WithStatement(EdgeBody(r.Statement));}
    public override SyntaxNode? VisitDoStatement(DoStatementSyntax n){
        var r=(DoStatementSyntax)base.VisitDoStatement(n)!;return r.WithStatement(EdgeBody(r.Statement));}
    public override SyntaxNode? VisitForStatement(ForStatementSyntax n){
        var r=(ForStatementSyntax)base.VisitForStatement(n)!;return r.WithStatement(EdgeBody(r.Statement));}
    public override SyntaxNode? VisitForEachStatement(ForEachStatementSyntax n){
        var r=(ForEachStatementSyntax)base.VisitForEachStatement(n)!;
        if(model.GetTypeInfo(n.Expression).Type is not IArrayTypeSymbol {Rank:1})return r.WithStatement(EdgeBody(r.Statement));
        var site=Site();
        var name="__flArray"+site;var index="__flElement"+site;
        // 数组表达式只求一次；原循环的每次读取都经过实例+下标门禁，break 与 continue 指向同一循环。
        var body=EdgeBody(r.Statement);
        return ParseStatement("{var "+name+"="+r.Expression.NormalizeWhitespace().ToFullString()+";for(int "+index+"=0;"+index+"<"+name+".Length;"+index+"++){"+
            r.Type.NormalizeWhitespace().ToFullString()+" "+r.Identifier.Text+"="+Audit+".Cell("+name+","+index+","+site+");"+body.NormalizeWhitespace().ToFullString()+"}}");
    }
    public override SyntaxNode? VisitReturnStatement(ReturnStatementSyntax n){
        var r=(ReturnStatementSyntax)base.VisitReturnStatement(n)!;
        if(r.Expression==null || model.GetEnclosingSymbol(n.SpanStart) is not IMethodSymbol {ReturnType:IArrayTypeSymbol type})return r;
        return r.WithExpression(ParseExpression(Audit+".Birth<"+type.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat)+">("+r.Expression.NormalizeWhitespace().ToFullString()+","+Site()+")"));
    }
    public override SyntaxNode? VisitSwitchSection(SwitchSectionSyntax n){
        var r=(SwitchSectionSyntax)base.VisitSwitchSection(n)!;return r.WithStatements(r.Statements.Insert(0,Edge()));}
    public override SyntaxNode? VisitGotoStatement(GotoStatementSyntax n)=>throw new NotSupportedException("托管部门禁止 goto 绕过交接："+n);
    public override SyntaxNode? VisitLabeledStatement(LabeledStatementSyntax n)=>throw new NotSupportedException("托管部门禁止平铺标签入口："+n);

    // 名字绑定到原树；访问另一个文件声明的字段/属性时，以真实所有域和当前位置签发数据票。
    int DataOwner(ExpressionSyntax n){
        var symbol=model.GetSymbolInfo(n).Symbol;
        if(symbol is not (IFieldSymbol or IPropertySymbol))return 0;
        if(symbol is IFieldSymbol {IsConst:true})return 0;
        var tree=symbol.Locations.FirstOrDefault(x=>x.IsInSource)?.SourceTree;
        if(tree==null||!domains.TryGetValue(tree,out int owner)||owner==home)return 0;
        if(n.Ancestors().Any(a=>a is AttributeSyntax||a is InvocationExpressionSyntax i&&i.Expression.ToString()=="nameof"))return 0;
        return owner;
    }
    static bool LValue(ExpressionSyntax n)=>n.Parent switch {
        AssignmentExpressionSyntax a when a.Left==n=>true,
        ArgumentSyntax a when a.RefKindKeyword.RawKind!=0=>true,
        ArgumentSyntax {Parent:TupleExpressionSyntax tuple}=>LValue(tuple),
        PrefixUnaryExpressionSyntax p when p.IsKind(SyntaxKind.PreIncrementExpression)||p.IsKind(SyntaxKind.PreDecrementExpression)=>true,
        PostfixUnaryExpressionSyntax p when p.IsKind(SyntaxKind.PostIncrementExpression)||p.IsKind(SyntaxKind.PostDecrementExpression)=>true,
        RefExpressionSyntax=>true,
        _=>false
    };
    static int Direction(ExpressionSyntax n) => n.Parent switch {
        AssignmentExpressionSyntax a when a.Left==n => a.IsKind(SyntaxKind.SimpleAssignmentExpression)?1:2,
        ArgumentSyntax a when a.RefKindKeyword.IsKind(SyntaxKind.OutKeyword)=>1,
        ArgumentSyntax a when a.RefKindKeyword.IsKind(SyntaxKind.RefKeyword)=>2,
        ArgumentSyntax {Parent:TupleExpressionSyntax tuple}=>Direction(tuple),
        PrefixUnaryExpressionSyntax p when p.IsKind(SyntaxKind.PreIncrementExpression)||p.IsKind(SyntaxKind.PreDecrementExpression)=>2,
        PostfixUnaryExpressionSyntax p when p.IsKind(SyntaxKind.PostIncrementExpression)||p.IsKind(SyntaxKind.PostDecrementExpression)=>2,
        RefExpressionSyntax=>2,
        _=>0
    };
    ExpressionSyntax Read(ExpressionSyntax n,ExpressionSyntax rewritten){
        int owner=DataOwner(n);
        if(owner==0)return rewritten;
        var symbol=model.GetSymbolInfo(n).Symbol;
        var type=symbol is IPropertySymbol p?p.Type:((IFieldSymbol)symbol!).Type;
        if(n.Parent is AssignmentExpressionSyntax a && a.Left==n && n.Ancestors().Any(x=>x is InitializerExpressionSyntax init && init.IsKind(SyntaxKind.ObjectInitializerExpression)))return rewritten;
        if(LValue(n)){
            var auth=Ticket(owner,Direction(n));
            if(symbol is IFieldSymbol)return ParseExpression(auth+".Location(ref "+rewritten.NormalizeWhitespace().ToFullString()+")").WithTriviaFrom(rewritten);
            if(rewritten is MemberAccessExpressionSyntax m && symbol?.IsStatic==false)
                return m.WithExpression(ParseExpression(auth+".Value("+m.Expression.NormalizeWhitespace().ToFullString()+")"));
            if(rewritten is IdentifierNameSyntax id && symbol?.IsStatic==false)return ParseExpression(auth+".Value(this)."+id.Identifier.Text);
            throw new NotSupportedException("静态属性左值需要独立写门禁："+n);
        }
        if(symbol is IFieldSymbol {IsReadOnly:false}&&type.IsValueType&&n.Parent is MemberAccessExpressionSyntax parent&&parent.Expression==n && parent.Parent is InvocationExpressionSyntax)
            return ParseExpression(Ticket(owner)+".Location(ref "+rewritten.NormalizeWhitespace().ToFullString()+")").WithTriviaFrom(rewritten);
        var suffix=type.IsReferenceType && n.Parent?.IsKind(SyntaxKind.SuppressNullableWarningExpression)!=true && model.GetTypeInfo(n).Nullability.FlowState==NullableFlowState.NotNull?"!":"";
        return ParseExpression(Ticket(owner)+".Value("+rewritten.NormalizeWhitespace().ToFullString()+")"+suffix).WithTriviaFrom(rewritten);
    }
    public override SyntaxNode? VisitInterpolation(InterpolationSyntax n){
        var r=(InterpolationSyntax)base.VisitInterpolation(n)!;
        return r.WithExpression(ParenthesizedExpression(r.Expression));
    }
    public override SyntaxNode? VisitMemberAccessExpression(MemberAccessExpressionSyntax n)=>Read(n,(ExpressionSyntax)base.VisitMemberAccessExpression(n)!);
    public override SyntaxNode? VisitIdentifierName(IdentifierNameSyntax n){
        if(n.Parent is MemberAccessExpressionSyntax m&&m.Name==n || n.Parent is MemberBindingExpressionSyntax || n.Parent is NameColonSyntax||n.Parent is NameEqualsSyntax)return n;
        return Read(n,n);
    }
    public override SyntaxNode? VisitAssignmentExpression(AssignmentExpressionSyntax n){
        var r=(AssignmentExpressionSyntax)base.VisitAssignmentExpression(n)!;
        if(n.Parent is InitializerExpressionSyntax init&&init.IsKind(SyntaxKind.ObjectInitializerExpression)){
            var owner=DataOwner(n.Left);if(owner!=0) return r.WithRight(ParseExpression(Ticket(owner,1)+".Value<"+model.GetTypeInfo(n.Left).Type!.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat)+">("+r.Right.NormalizeWhitespace().ToFullString()+")"));
        }
        return r;
    }
}
