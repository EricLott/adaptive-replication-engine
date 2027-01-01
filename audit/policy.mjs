import {readFileSync} from 'node:fs';

export const example = Object.freeze(JSON.parse(readFileSync(new URL('./venter/case.json',import.meta.url))));
const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const functions = new Map([['mean',1],['weighted.mean',2],['sum',1],['abs',1]]);
const reserved = new Set('NA NaN NULL Inf TRUE FALSE T F if else repeat while function for in next break result d cat stopifnot is.finite length sprintf'.split(' '));
const invalid = message => {throw Object.assign(Error(message),{status:400});};
export function validateStudy(raw) {
  if(!raw||typeof raw!=='object') invalid('Attach a study.');
  const {paper,file,code,firstLine,csv,metric,expected,tolerance,material}=raw;
  for(const [label,text,limit] of [['Manuscript',paper,12288],['R source',code,24576],['CSV',csv,102400],['Metric',metric,120],['Filename',file,120]]) {
    if(typeof text!=='string'||!text.trim()||Buffer.byteLength(text)>limit||/[\0\u202a-\u202e\u2066-\u2069]/.test(text))
      invalid(label+' is missing, too large, or contains unsafe characters.');
  }
  if(!/^[a-zA-Z0-9_][a-zA-Z0-9._ -]*\.[rR]$/.test(file)||firstLine!==1)
    invalid('Use one .R file starting at line 1. Stata and scientific Python are unsupported.');
  if(![expected,tolerance,material].every(Number.isFinite)||tolerance<0||material<=0)
    invalid('Enter a finite reported value, nonnegative tolerance and positive material threshold.');
  const [header,...rows]=csv.trimEnd().split(/\r?\n/), cols=header.split(',');
  if(cols.length>64||new Set(cols).size!==cols.length||
    cols.some(x=>!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(x)||reserved.has(x)||functions.has(x)))
    invalid('Use up to 64 unique R column names with letters, digits and underscores.');
  if(!rows.length||rows.some(row=>{const cells=row.split(',');return cells.length!==cols.length||
    cells.some(s=>!number.test(s)||!Number.isFinite(Number(s)));}))
    invalid('Supply rectangular numeric CSV data with a header and no missing values.');
  const s=Object.freeze({paper,file,code,firstLine,csv,metric,expected,tolerance,material});
  compile(s);
  return s;
}

// Parse every character. Whitespace never joins two lexical tokens. No indexing,
// assignments, strings, arbitrary calls, comments or additional statements in an expression.
function parse(expr,columns) {
  const pattern=/\s+|weighted\.mean|[A-Za-z][A-Za-z0-9_]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[-+*/(),]/gy;
  const tokens=[];
  const bad=()=>invalid('Only numeric CSV columns, arithmetic, mean, sum, weighted.mean and abs are supported.');
  let at=0;
  while(at<expr.length) {
    const m=pattern.exec(expr);
    if(!m||tokens.length>200)bad();
    if(m[0].trim())tokens.push(m[0]);
    at=pattern.lastIndex;
  }
  let i=0;
  const expect=s=>{if(tokens[i++]!==s)bad();};
  function term() {
    const t=tokens[i++];
    if(t==='+'||t==='-') term();
    else if(t==='('){expression();expect(')');}
    else if(functions.has(t)){
      expect('(');expression();
      if(functions.get(t)===2){expect(',');expression();}
      expect(')');
    }else if(!columns.includes(t)&&!(number.test(t)&&Number.isFinite(Number(t))))bad();
  }
  function expression(){term();while(['+','-','*','/'].includes(tokens[i])){i++;term();}}
  expression();
  if(i!==tokens.length)bad();
  return tokens;
}

export function compile(study,code=study.code) {
  const lines=code.split(/\r?\n/), columns=study.csv.split(/\r?\n/,1)[0].split(',');
  const body=['d <- read.csv("/input/data.csv", check.names=FALSE, colClasses="numeric")',
    ...columns.map(c=>c+' <- d[["'+c+'"]]')];
  let expr, index;
  if(study===example){
    // Only the pinned archive has a multi-line adapter. Run both original R expressions verbatim.
    index=lines.findIndex(l=>/^\s*diffRel\s*=/.test(l));
    expr=lines[index]?.match(/^\s*diffRel\s*=\s*(.+),\s*$/)?.[1];
    const aggregate=lines.map(l=>l.match(/^\s*summarise\(val = (weighted\.mean\(val, pop18\))\) %>%$/)?.[1]).find(Boolean);
    if(!expr||!aggregate)invalid('The archive calculation could not be selected.');
    body.push('val <- '+expr,'result <- '+aggregate);
  }else{
    const active=lines.flatMap((l,i)=>l.trim()&&!l.trimStart().startsWith('#')?[i]:[]);
    index=active[0];
    expr=lines[index]?.match(/^\s*result\s*<-\s*(.+)$/)?.[1];
    if(active.length!==1||!expr) invalid('Use a single assignment such as result <- mean(x). Only whole-line comments are allowed.');
    body.push(lines[index]);
  }
  const tokens=parse(expr,columns);
  body.push('stopifnot(length(result)==1, is.finite(result))','cat(sprintf("%.17g\\n", result))','');
  return {index,tokens,script:body.join('\n')};
}

export function proposal(study,flag) {
  if(!flag||flag.file!==study.file||flag.claim.trim().length<8||!study.paper.includes(flag.claim.trim())||
    /[\r\n]/.test(flag.before+flag.after))invalid('A quote or source reference could not be verified.');
  const orig=compile(study), index=flag.line-study.firstLine;
  const lines=study.code.split('\n'), line=lines[index]?.replace(/\r$/,'');
  if(index!==orig.index||line?.trim()!==flag.before.trim())invalid('The edit is outside the supported calculation.');
  const after=line.match(/^\s*/)[0]+flag.after.trim();
  lines[index]=after+(lines[index].endsWith('\r')?'\r':'');
  const code=lines.join('\n'), next=compile(study,code);
  if(orig.tokens.length!==next.tokens.length||orig.tokens.filter((t,i)=>t!==next.tokens[i]).length!==1||
    line.replace(/\s/g,'')===after.replace(/\s/g,''))invalid('A patch must change exactly one expression token.');
  return {line:flag.line,before:line,after,code,script:next.script};
}

export function assess(study,review) {
  const reasons=review.flags.map(flag=>{
    try { proposal(study,flag);return ''; }
    catch(e){return e.status===400?e.message:'Unsupported proposal.';}
  });
  const eligible=reasons.map(r=>!r);
  return {...review,eligible,reasons,reason:reasons.find(Boolean)||(!eligible.length?'No supported contradiction was proposed.':''),
    verdict:eligible.some(Boolean)?null:'Needs human review'};
}
