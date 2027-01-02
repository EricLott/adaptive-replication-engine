import {readFileSync} from 'node:fs';

export const example = Object.freeze(JSON.parse(readFileSync(new URL('./venter/case.json',import.meta.url))));
const {paper,code} = JSON.parse(readFileSync(new URL('./venter/context.json',import.meta.url)));
export const liveExample = Object.freeze({...example,paper,code});
const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const functions = new Map([['mean',1],['weighted.mean',2],['sum',1],['abs',1]]);
const reserved = new Set('NA NA_integer_ NA_real_ NA_complex_ NA_character_ NaN NULL Inf TRUE FALSE T F if else repeat while function for in next break result d cat stopifnot is.finite length sprintf'.split(' '));
const validName = x => /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(x)&&!reserved.has(x)&&!functions.has(x);
const invalid = message => {throw Object.assign(Error(message),{status:400});};
function columnNames(csv) {
  const cols=csv.split(/\r?\n/,1)[0].split(',');
  if(cols.length>64||new Set(cols).size!==cols.length||!cols.every(validName))
    invalid('Use up to 64 unique R column names with letters, digits and underscores.');
  return cols;
}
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
  const [, ...rows]=csv.trimEnd().split(/\r?\n/), cols=columnNames(csv);
  if(!rows.length||rows.some(row=>{const cells=row.split(',');return cells.length!==cols.length||
    cells.some(s=>!number.test(s)||!Number.isFinite(Number(s)));}))
    invalid('Supply rectangular numeric CSV data with a header and no missing values.');
  const s=Object.freeze({paper,file,code,firstLine,csv,metric,expected,tolerance,material});
  compile(s);
  return s;
}

// Parse every character. Whitespace never joins two lexical tokens. No indexing,
// assignments, strings, arbitrary calls, comments or additional statements in an expression.
function parse(expr,names) {
  const pattern=/[ \t]+|weighted\.mean|[A-Za-z][A-Za-z0-9_]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[-+*/(),]/gy;
  const tokens=[];
  const bad=()=>invalid('Use numeric columns, earlier assignments, arithmetic, mean, sum, weighted.mean or abs.');
  let at=0;
  while(at<expr.length) {
    const m=pattern.exec(expr);
    if(!m)bad();
    if(m[0].trim())tokens.push(m[0]);
    if(tokens.length>200)invalid('Use at most 200 tokens per expression.');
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
    }else if(!names.has(t)&&!(number.test(t)&&Number.isFinite(Number(t))))bad();
  }
  function expression(){term();while(['+','-','*','/'].includes(tokens[i])){i++;term();}}
  expression();
  if(i!==tokens.length)bad();
  return tokens;
}

// Both pinned extracts preserve the source line numbers. The surrounding
// pipeline is context only. Each stage can use only its own input columns.
function archiveSteps(lines,firstLine) {
  const index=346-firstLine, summary=459-firstLine;
  const relative=lines[index]?.match(/^[ \t]*diffRel[ \t]*=[ \t]*(.+),[ \t]*$/)?.[1];
  const aggregate=lines[summary]?.match(/^[ \t]*summarise\([ \t]*val[ \t]*=[ \t]*(.+)\)[ \t]*%>%[ \t]*$/)?.[1];
  if(!relative||!aggregate)invalid('Keep the archive assignment and pipeline intact.');
  const relativeTokens=parse(relative,new Set(['observed','predic']));
  const summaryTokens=parse(aggregate,new Set(['val','pop18']));
  if(!relativeTokens.some(t=>t==='observed'||t==='predic'))invalid('Use an observed or predicted value.');
  if(!summaryTokens.includes('val'))invalid('The summary must use the calculated values.');
  return [
    {index,name:'val',tokens:relativeTokens,source:'val <- '+relative},
    {index:summary,name:'result',tokens:summaryTokens,source:'result <- '+aggregate}
  ];
}

function uploadSteps(lines,columns) {
  const names=new Set(columns), unused=new Set(), steps=[];
  for(const [index,source] of lines.entries()){
    if(!source.trim()||source.trimStart().startsWith('#'))continue;
    if(steps.length===8)invalid('Use at most eight assignments, including result.');
    if(source.length>2000)invalid('Use at most 2,000 characters per assignment.');
    if(steps.at(-1)?.name==='result')invalid('The last assignment must set result.');
    const match=source.match(/^[ \t]*([A-Za-z][A-Za-z0-9_]*)[ \t]*<-[ \t]*(.+)$/);
    if(!match)invalid('Put each assignment on its own line using <-. Comments need a separate line.');
    const [,name,expr]=match;
    if((name!=='result'&&!validName(name))||names.has(name))
      invalid('Use a new, nonreserved name for each assignment. Do not overwrite columns.');
    const tokens=parse(expr,names);
    for(const token of tokens)unused.delete(token);
    if(name!=='result')unused.add(name);
    names.add(name);
    steps.push({index,name,tokens,source});
  }
  if(steps.at(-1)?.name!=='result')invalid('End with an assignment such as result <- mean(x).');
  if(unused.size)invalid('Every intermediate assignment must contribute to result.');
  return steps;
}

function program(study,code) {
  const lines=code.split(/\r?\n/), columns=columnNames(study.csv);
  const pinned=study===example||study===liveExample;
  const steps=pinned?archiveSteps(lines,study.firstLine):uploadSteps(lines,columns);
  const body=['d <- read.csv("/input/data.csv", check.names=FALSE, colClasses="numeric")',
    ...columns.map(c=>c+' <- d[["'+c+'"]]'),...steps.map(s=>s.source),
    'stopifnot(length(result)==1, is.finite(result))','cat(sprintf("%.17g\\n", result))',''];
  return {steps,columns,primary:pinned?steps[0]:steps.at(-1),script:body.join('\n')};
}

export function compile(study,code=study.code) {
  const {primary:{index,tokens},script}=program(study,code);
  return {index,tokens,script};
}

export function proposal(study,flag) {
  if(!flag||flag.file!==study.file||!Number.isSafeInteger(flag.line)||typeof flag.claim!=='string'||
    flag.claim.trim().length<8||!study.paper.includes(flag.claim.trim())||
    [flag.before,flag.after].some(s=>typeof s!=='string'||!s.trim()||s.length>2000||/[\r\n\u2028\u2029]/.test(s)))
    invalid('A quote or source reference could not be verified.');
  const index=flag.line-study.firstLine;
  const orig=program(study,study.code).steps.find(s=>s.index===index);
  const lines=study.code.split('\n'), line=lines[index]?.replace(/\r$/,'');
  if(!orig||line.trim()!==flag.before.trim())invalid('The edit is outside the supported calculation.');
  const after=line.match(/^\s*/)[0]+flag.after.trim();
  lines[index]=after+(lines[index].endsWith('\r')?'\r':'');
  const code=lines.join('\n'), {steps,script,columns}=program(study,code);
  const next=steps.find(s=>s.index===index);
  if(next?.name!==orig.name)invalid('Keep the assignment target unchanged.');
  if(orig.tokens.join(' ')===next.tokens.join(' '))invalid('Spacing alone does not change the expression.');
  if(!steps.some(s=>s.tokens.some(t=>columns.includes(t))))
    invalid('The calculation must use at least one input column.');
  return {line:flag.line,before:line,after,code,script};
}

export function assess(study,review) {
  const reasons=review.flags.map(flag=>{
    try { proposal(study,flag);return ''; }
    catch(e){return e.status===400?e.message:'Unsupported proposal.';}
  });
  const eligible=reasons.map(r=>!r);
  return {...review,eligible,reasons,reason:reasons.find(Boolean)||(!eligible.length?'No discrepancy proposed.':''),
    verdict:!eligible.length||eligible.some(Boolean)?null:'Needs human review'};
}
