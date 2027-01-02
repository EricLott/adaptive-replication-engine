import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyApproved,original} from './engine.mjs';
import {assess,compile,example,liveExample,proposal,validateStudy} from './policy.mjs';

const studyFor=code=>validateStudy({
  paper:'We used the weighted average of the signed changes.',file:'changes.R',firstLine:1,
  csv:'x,y,w\n2,1,1\n7,4,3\n',code,metric:'Change',expected:2,tolerance:0,material:0.1
});
const edit=(study,line,after)=>({
  file:study.file,claim:study.paper.slice(0,60),line,
  before:study.code.split(/\r?\n/)[line-study.firstLine],after
});

test('each assignment is independently editable at its original line number',()=>{
  const study=studyFor('# source\r\n  change <- x - y\r\n\r\nresult <- mean(change)\r\n');
  const flags=[edit(study,2,'change <- y - x'),edit(study,4,'result <- weighted.mean(change, w)')];
  const review=assess(study,{flags});
  assert.deepEqual(review.eligible,[true,true]);
  assert.equal(review.verdict,null);
  assert.equal(compile(study).index,3);
  const first=proposal(study,flags[0]), last=proposal(study,flags[1]);
  assert.equal(first.code,study.code.replace('x - y','y - x'));
  assert.equal(last.code,study.code.replace('mean(change)','weighted.mean(change, w)'));
  assert.match(first.script,/\n  change <- y - x\nresult <- mean\(change\)\n/);
  assert.match(last.script,/\n  change <- x - y\nresult <- weighted.mean\(change, w\)\n/);
  assert.doesNotMatch(first.script,/# source/);
});

test('one through eight assignments support constants, prior variables and nested arithmetic',()=>{
  assert.ok(compile(studyFor('result <- abs(-sum(x) + 1.2e-3)')));
  const eight=['scale_1 <- 1e2','a <- x - y','b <- abs(a)','c <- b * scale_1',
    'delta <- c / y','positive <- +delta','average <- weighted.mean(positive, w)','result <- average / 2'];
  const study=studyFor(eight.join('\n'));
  assert.ok(compile(study).script.includes(study.code));
  assert.ok(proposal(study,edit(study,1,'scale_1 <- 1000')));
  assert.throws(()=>studyFor('extra <- x\n'+study.code.replace('x - y','extra - y')),/eight/);
  assert.throws(()=>studyFor('result <- '+'x+'.repeat(100)+'x'),/200 tokens/);
  assert.throws(()=>studyFor('result <- '+' '.repeat(2000)+'x'),/2,000/);
});

test('reject shadowing, reassignment, unused variables and malformed programs',()=>{
  for(const code of ['# empty','a <- x','x <- y\nresult <- x','a <- x\na <- a+y\nresult <- a',
    'result <- x\nresult <- y','result <- x\na <- y','a <- later\nlater <- x\nresult <- a',
    'a <- a + x\nresult <- a','a <- x\nb <- a\nresult <- y','sum <- x\nresult <- sum',
    'd <- x\nresult <- d','NA_real_ <- x\nresult <- NA_real_','result <- mean(z)',
    'a <- mean(x); quit()\nresult <- a','result <- mean(x) # text','result <- s um(x)',
    'result <- 1e999','result <- x\ry','result <- x\u2028+y']){
    assert.throws(()=>studyFor(code),{status:400},code);
  }
});

test('recheck the entire program and the exact source line for each replacement',()=>{
  const study=studyFor('# comment\na <- x - y\nresult <- mean(a)');
  const flag=edit(study,2,'a <- y - x');
  for(const candidate of [edit(study,1,'b <- y'),{...flag,line:'2'},{...flag,before:'a <- y'},
    {...flag,claim:'An unrelated manuscript.'},edit(study,3,'result <- mean(y)'),
    ...['a <- x-y','b <- x-y','# deleted','a <- result','a <- mean(y, w)','a <- x; quit()',
      'a <- y\nquit()','a <- sum(x)()','a <- x # hidden','a <- 42','a <- system(x)',
      'a <- y[1]','a <- b <- x','a <- weighted.mean(x,w,1)'].map(after=>({...flag,after}))]){
    assert.throws(()=>proposal(study,candidate),{status:400},candidate.after);
  }
});

test('both archive excerpts run identical expressions and permit only their two calculation lines',()=>{
  assert.notEqual(example.code,liveExample.code);
  assert.equal(compile(example).script,compile(liveExample).script);
  for(const study of [example,liveExample]){
    const relative=edit(study,346,'diffRel = (predic-observed)/predic*100,');
    const summary=edit(study,459,'summarise(val = mean(val)) %>%');
    assert.match(proposal(study,relative).script,/val <- \(predic-observed\)\/predic\*100\nresult <- weighted.mean/);
    assert.match(proposal(study,summary).script,/val <- \(observed-predic\)\/observed\*100\nresult <- mean\(val\)/);
    for(const flag of [edit(study,347,relative.after),edit(study,346,'diffRel = pop18,'),
      edit(study,346,'diffRel = 0,'),edit(study,459,'summarise(val = mean(observed)) %>%'),
      edit(study,459,'summarise(val = mean(pop18)) %>%'),edit(study,459,'summarise(val = mean(val))'),
      edit(study,459,'summarise(val = mean(val);quit()) %>%')]){
      assert.throws(()=>proposal(study,flag),{status:400},flag.after);
    }
    assert.throws(()=>compile({...study}),{status:400});
  }
});

test('no discrepancy and an unsupported proposal are separate outcomes',()=>{
  const study=studyFor('result <- mean(x)');
  assert.deepEqual(assess(study,{flags:[]}),{
    flags:[],eligible:[],reasons:[],reason:'No discrepancy proposed.',verdict:null
  });
  assert.equal(assess(study,{flags:[edit(study,1,'result <- quit()')]}).verdict,'Needs human review');
});

test('isolated R applies each edit independently to the same original',{skip:process.env.ADAPTIVE_TEST_R!=='1'},async()=>{
  const study=studyFor('change <- x - y\nresult <- mean(change)');
  const base=await original(study);
  assert.equal(base.verdict,null,base.original.stderr);
  assert.equal(base.original.value,2);
  for(const [line,after,expected] of [[1,'change <- y - x',-2],[2,'result <- weighted.mean(change, w)',2.5]]){
    const report=await applyApproved(study,edit(study,line,after),base);
    assert.equal(report.patched.value,expected,report.patched.stderr);
    assert.equal(report.delta,expected-2);
    assert.equal(report.hashes.environment,report.hashes.patchedEnvironment);
  }
});
