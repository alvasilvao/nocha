// What this device's copies hold (lib/saved-pages.ts) is drawn by whatever build comes next. When this fails: a page's
// data changed shape. Add one to FORMAT there, and put the new shape and number here.
import path from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'
import { FORMAT } from '#/lib/saved-pages'

const SRC = path.resolve(import.meta.dirname, '../src')

/** The type of `name` in `file` written out in full, Nocha's own types inside it too. */
function shapes(wanted: [file: string, name: string][]) {
  const files = wanted.map(([f]) => path.join(SRC, f))
  const program = ts.createProgram(files, { strict: true, noEmit: true, skipLibCheck: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX, paths: { '#/*': [`${SRC}/*`] } })
  const checker = program.getTypeChecker()
  const write = (t: ts.Type, seen: ts.Type[]): string => {
    if (t.isUnion()) return [...new Set(t.types.map((x) => write(x, seen)))].sort().join('|')
    if (checker.isArrayType(t)) return `[${write(checker.getTypeArguments(t as ts.TypeReference)[0], seen)}]`
    if (!(t.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection))) return checker.typeToString(t)
    if (seen.includes(t)) return '…'
    return `{${checker
      .getPropertiesOfType(t)
      .map((p) => `${p.name}${p.flags & ts.SymbolFlags.Optional ? '?' : ''}:${write(checker.getTypeOfSymbol(p), [...seen, t])}`)
      .sort()
      .join(',')}}`
  }
  return wanted.map(([, name], i) => {
    const source = program.getSourceFile(files[i])!
    const symbol = checker.getExportsOfModule(checker.getSymbolAtLocation(source)!).find((s) => s.name === name)!
    return `${name} ${write(checker.getDeclaredTypeOfSymbol(symbol), [])}`
  })
}

it('is the shape this format number is for', { timeout: 60_000 }, () => {
  expect({
    FORMAT,
    shapes: shapes([
      ['server/channels.server.ts', 'ChannelPage'],
      ['server/thread-view.server.ts', 'ThreadPage'],
      ['server/note-view.server.ts', 'NoteView'],
    ]),
  }).toMatchInlineSnapshot(`
    {
      "FORMAT": 12,
      "shapes": [
        "ChannelPage {channel:{dm:null|{icon:string,label:string},gettingStarted:null|string,icon:string,id:string,name:string,silent:false|true},intro?:null|undefined|{about:string,default:false|true,id:string,jobs:[{icon:string,label:string,name:string,paused:false|true,timezone?:string|undefined,when:[string]}]},lastReadId:number,messages:[{agentMark?:"done"|"failed"|"needs-me"|"queued"|"working"|undefined,author:string,authorIcon:null|string,authorName:string,createdAt:number,day:string,html:string,id:number,isReply:false|true,look:"chat"|"day"|"entry",noteAt:number,noteBody:null|string,noteDrawn?:undefined|{},noteHash:null|string,noteHtml?:string|undefined,noteId:null|string,previews:[{description:null|string,image:null|string,site:string,title:string,url:string}],reactions:[string],reminder:null|{due:false|true,dueAt:number},thread?:undefined|{answering:null|{replyId:number,startedAt:number,state:"queued"|"running",steps:[string],who?:string|undefined},botAnswers:false|true,canReply:false|true,lastAt:null|number,question:false|true,replies:number,unread:number},time:string,todo:false|true}],nextRun?:null|number|undefined,pinned:[{agentMark?:"done"|"failed"|"needs-me"|"queued"|"working"|undefined,author:string,authorIcon:null|string,authorName:string,createdAt:number,day:string,html:string,id:number,isReply:false|true,look:"chat"|"day"|"entry",noteAt:number,noteBody:null|string,noteDrawn?:undefined|{},noteHash:null|string,noteHtml?:string|undefined,noteId:null|string,previews:[{description:null|string,image:null|string,site:string,title:string,url:string}],reactions:[string],reminder:null|{due:false|true,dueAt:number},thread?:undefined|{answering:null|{replyId:number,startedAt:number,state:"queued"|"running",steps:[string],who?:string|undefined},botAnswers:false|true,canReply:false|true,lastAt:null|number,question:false|true,replies:number,unread:number},time:string,todo:false|true}],reply?:null|undefined|{answers:null|string,botAnswers:false|true,draft:null|string,mentionable:[{icon:string,id:string,label:string}],post:{author:string,createdAt:number,id:number,noteId:null|string},title:string}}",
        "ThreadPage {answering:null|{replyId:number,startedAt:number,state:"queued"|"running",steps:[string],who?:string|undefined},answers:null|string,botAnswers:false|true,canReply:false|true,channel:{icon:string,id:string,name:string},draft:null|string,lastReadId:number,mentionable:[{icon:string,id:string,label:string}],plan:null|number,planAction:"Create job"|"Create project"|"Remove script"|"Use script"|null,post:{agentMark?:"done"|"failed"|"needs-me"|"queued"|"working"|undefined,author:string,authorIcon:null|string,authorName:string,createdAt:number,day:string,html:string,id:number,isReply:false|true,look:"chat"|"day"|"entry",noteAt:number,noteBody:null|string,noteDrawn?:undefined|{},noteHash:null|string,noteHtml?:string|undefined,noteId:null|string,previews:[{description:null|string,image:null|string,site:string,title:string,url:string}],reactions:[string],reminder:null|{due:false|true,dueAt:number},thread?:undefined|{answering:null|{replyId:number,startedAt:number,state:"queued"|"running",steps:[string],who?:string|undefined},botAnswers:false|true,canReply:false|true,lastAt:null|number,question:false|true,replies:number,unread:number},time:string,todo:false|true},replies:[{agentMark?:"done"|"failed"|"needs-me"|"queued"|"working"|undefined,author:string,authorIcon:null|string,authorName:string,createdAt:number,day:string,failedReply:null|number,html:string,id:number,isReply:false|true,look:"chat"|"day"|"entry",noteAt:number,noteBody:null|string,noteDrawn?:undefined|{},noteHash:null|string,noteHtml?:string|undefined,noteId:null|string,previews:[{description:null|string,image:null|string,site:string,title:string,url:string}],reactions:[string],reminder:null|{due:false|true,dueAt:number},thread?:undefined|{answering:null|{replyId:number,startedAt:number,state:"queued"|"running",steps:[string],who?:string|undefined},botAnswers:false|true,canReply:false|true,lastAt:null|number,question:false|true,replies:number,unread:number},time:string,todo:false|true}],title:string,unanswered:null|number}",
        "NoteView {article:null|{html:string,saved:null|{done:false|true,id:number,kind:"read"},site:string,url:string},at:number,backlinks:[{excerpt:string,folder:string,id:string,lines:[string],title:string,when:string}],body:string,changes:[{at:number,how:string,id:number,summary:string,who:string}],drawn?:undefined|{},folder:string,hash:string,html?:string|undefined,id:string,news:null|{added:[string],at:number,changes:[{at:number,how:string,id:number,summary:string,who:string}],folder:string,hash:string,id:string,more:number,removed:number,title:string},post?:undefined|{channel:string,id:number,thread:false|true},reminderAt:null|number,title:string,when:string}",
      ],
    }
  `)
})
