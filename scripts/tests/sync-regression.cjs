const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const esbuild=require('esbuild');
const root=process.argv[2]||path.resolve(__dirname,'../..');
const cases=[];let code;
fs.mkdirSync(path.join(root,'test-results'),{recursive:true});
async function build(){
 const firebase=fs.readFileSync(path.join(root,'src/lib/cloud.ts'),'utf8');
 const exports=[...firebase.matchAll(/export (?:const|async function|function) (\w+)/g)].map(m=>m[1]);
 const stub='export const auth={currentUser:null};'+exports.filter(n=>n!=='auth').map(n=>`export const ${n}=${n==='auth'?'{currentUser:null}':n.startsWith('subscribe')?'(...args)=>()=>{}':'async (...args)=>{}'};`).join('\n');
 const entry=`export * as events from './src/utils/storageEvents';export * as jp from './src/utils/japaneseStorage';export * as store from './src/utils/storage';export * as vocab from './src/utils/vocabulary';export * as progress from './src/utils/studyProgressStorage';export * as bus from './src/utils/realtimeSync';`;
 const result=await esbuild.build({stdin:{contents:entry,resolveDir:root,loader:'ts'},bundle:true,write:false,format:'iife',globalName:'testApi',platform:'browser',logLevel:'silent',plugins:[{name:'offline-firebase',setup(build){build.onResolve({filter:/lib\/cloud$/},()=>({path:'firebase-mock',namespace:'mock'}));build.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:stub,loader:'ts'}));}}]});code=result.outputFiles[0].text;
}
function browser(){
 const shared=new Map(),tabs=[],channels=[];let clock=Date.now();
 function tab(){
  const listeners={};const window={addEventListener(k,f){(listeners[k]??=new Set()).add(f)},removeEventListener(k,f){listeners[k]?.delete(f)},dispatchEvent(e){for(const f of listeners[e.type]||[])f(e)}};
  const storage={getItem:k=>shared.get(k)??null,setItem(k,v){const oldValue=shared.get(k)??null;v=String(v);shared.set(k,v);if(v!==oldValue) for(const other of tabs)if(other.window!==window)other.window.dispatchEvent({type:'storage',key:k,oldValue,newValue:v,storageArea:other.storage})},removeItem(k){const oldValue=shared.get(k)??null;shared.delete(k);for(const other of tabs)if(other.window!==window)other.window.dispatchEvent({type:'storage',key:k,oldValue,newValue:null})}};
  class Channel{constructor(name){this.name=name;channels.push(this)}postMessage(value){for(const c of channels)if(c!==this&&c.name===this.name)c.onmessage?.({data:structuredClone(value)})}close(){channels.splice(channels.indexOf(this),1)}}
  window.BroadcastChannel=Channel;
  const document={visibilityState:'visible',addEventListener:window.addEventListener,removeEventListener:window.removeEventListener};
  class TestDate extends Date{static now(){return ++clock}}
  const context=vm.createContext({window,document,localStorage:storage,BroadcastChannel:Channel,CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts?.detail}},Event:class{constructor(type){this.type=type}},console,Date:TestDate,setTimeout,clearTimeout,structuredClone});
  vm.runInContext(code,context);const result={window,storage,api:context.testApi};tabs.push(result);return result;
 }
 return {tab,shared};
}
function test(name,fn){try{fn();cases.push({name,status:'PASS'})}catch(e){cases.push({name,status:'FAIL',error:e.message})}}
function course(api){return structuredClone(api.jp.getCleanDefaultJpdCourse())}
(async()=>{await build();
 test('JPD123 adds the slide 8 word to both Lesson 7 vocabulary lists for saved courses',()=>{
  const env=browser(),a=env.tab(),email=a.api.jp.SUPER_ADMIN_EMAIL;
  const saved=course(a.api);
  saved.kanjiVocabVersion=1;
  saved.kanjiVocabList=saved.kanjiVocabList.filter(word=>!['v7-1','v7-37'].includes(word.id));
  const lesson=saved.lessons.find(item=>item.id==='jp-lesson-7-2');
  lesson.cards=lesson.cards.filter(word=>word.term!=='肉');
  lesson.cards[0].mastered=true;
  a.api.jp.saveJapaneseCourse(saved,email);

  const upgraded=env.tab().api.jp.getJapaneseCourses(email)[0];
  const words=upgraded.lessons.find(item=>item.id==='jp-lesson-7-2').cards;
  for(const list of [words,upgraded.kanjiVocabList]){
   const matches=list.filter(word=>word.term==='肉');
   assert.equal(matches.length,1);
   assert.equal(matches[0].reading,'にく');
  }
  assert.equal(words[0].mastered,true);
  assert.equal(upgraded.kanjiVocabList.some(word=>word.id==='v7-37'),false);
  assert.equal(env.tab().api.jp.getJapaneseCourses(email)[0].lessons.find(item=>item.id==='jp-lesson-7-2').cards.filter(word=>word.term==='肉').length,1);
 });
 test('JPD123 Lesson 7 restores the slide 8 kanji once for saved courses',()=>{
  const env=browser(),a=env.tab(),email=a.api.jp.SUPER_ADMIN_EMAIL;
  const saved=course(a.api);
  delete saved.kanjiCoreVersion;
  saved.kanjiList=saved.kanjiList.filter(card=>card.id!=='k-l7-7');
  saved.kanjiList[0].mastered=true;
  a.api.jp.saveJapaneseCourse(saved,email);
  const upgraded=env.tab().api.jp.getJapaneseCourses(email)[0];
  const niku=upgraded.kanjiList.filter(card=>card.kanji==='肉'&&card.lessonTag==='L7');
  assert.equal(niku.length,1);
  assert.equal(niku[0].onyomi,'ニク');
  assert.equal(upgraded.kanjiList[0].mastered,true);
  upgraded.kanjiList=upgraded.kanjiList.filter(card=>card.id!=='k-l7-7');
  a.api.jp.saveJapaneseCourse(upgraded,email);
  assert.equal(env.tab().api.jp.getJapaneseCourses(email)[0].kanjiList.some(card=>card.id==='k-l7-7'),false);
 });
 test('JPD123 Lesson 7 supplement upgrades saved vocabulary once and preserves edits',()=>{
  const env=browser(),a=env.tab(),email=a.api.jp.SUPER_ADMIN_EMAIL;
  const saved=course(a.api);
  delete saved.kanjiVocabVersion;
  saved.kanjiVocabList=saved.kanjiVocabList.filter(word=>!['v7-34','v7-35','v7-36','v7-37'].includes(word.id));
  saved.kanjiVocabList.find(word=>word.id==='v7-1').mastered=true;
  saved.kanjiVocabList.push({id:'custom-l7-tanaka',term:'田中さん',definition:'Thầy Tanaka',mastered:true});
  a.api.jp.saveJapaneseCourse(saved,email);
  const upgraded=env.tab().api.jp.getJapaneseCourses(email)[0];
  for(const [term,reading] of [['大学の門','だいがくのもん'],['野','の'],['半ば','なかば']]){
   const word=upgraded.kanjiVocabList.find(entry=>entry.term===term);
   assert.equal(word?.reading,reading);
  }
  assert.equal(upgraded.kanjiVocabList.find(word=>word.id==='v7-1').mastered,true);
  const tanaka=upgraded.kanjiVocabList.filter(word=>word.term==='田中さん');
  assert.equal(tanaka.length,1);
  assert.equal(tanaka[0].definition,'Thầy Tanaka');
  upgraded.kanjiVocabList=upgraded.kanjiVocabList.filter(word=>word.id!=='v7-37');
  a.api.jp.saveJapaneseCourse(upgraded,email);
  assert.equal(env.tab().api.jp.getJapaneseCourses(email)[0].kanjiVocabList.some(word=>word.id==='v7-37'),false);
 });
 test('JP mastery: saved true persists in a newly opened tab',()=>{const env=browser(),a=env.tab();const email=a.api.jp.SUPER_ADMIN_EMAIL;a.storage.setItem('mcq_user',JSON.stringify({email}));const c=course(a.api);c.lessons[0].cards[0].mastered=true;a.api.jp.saveJapaneseCourse(c,email);const b=env.tab();assert.equal(b.api.jp.getJapaneseCourses(email)[0].lessons[0].cards[0].mastered,true)});
 test('JP mastery: unmark persists after reopening',()=>{const env=browser(),a=env.tab();const email=a.api.jp.SUPER_ADMIN_EMAIL;const c=course(a.api);c.lessons[0].cards[0].mastered=true;a.api.jp.saveJapaneseCourse(c,email);c.lessons[0].cards[0].mastered=false;a.api.jp.saveJapaneseCourse(c,email);assert.equal(env.tab().api.jp.getJapaneseCourses(email)[0].lessons[0].cards[0].mastered,false)});
 test('JPD123 deleting a lesson does not restore all vocabulary on reload',()=>{const env=browser(),a=env.tab();const c=course(a.api),email=a.api.jp.SUPER_ADMIN_EMAIL;c.lessons=c.lessons.slice(1);a.api.jp.saveJapaneseCourse(c,email);assert.equal(env.tab().api.jp.getJapaneseCourses(email)[0].lessons.length,c.lessons.length)});
 test('JPD123 deleting a Kanji is retained on reload',()=>{const env=browser(),a=env.tab();const c=course(a.api),email=a.api.jp.SUPER_ADMIN_EMAIL;c.kanjiList=c.kanjiList.slice(1);a.api.jp.saveJapaneseCourse(c,email);assert.equal(env.tab().api.jp.getJapaneseCourses(email)[0].kanjiList.length,c.kanjiList.length)});
 test('JPD123 deleting grammar is retained on reload',()=>{const env=browser(),a=env.tab();const c=course(a.api),email=a.api.jp.SUPER_ADMIN_EMAIL;c.grammarPoints=c.grammarPoints.slice(1);a.api.jp.saveJapaneseCourse(c,email);assert.equal(env.tab().api.jp.getJapaneseCourses(email)[0].grammarPoints.length,c.grammarPoints.length)});
 test('JPD123 custom example edit survives reload',()=>{const env=browser(),a=env.tab();const c=course(a.api),email=a.api.jp.SUPER_ADMIN_EMAIL;c.lessons[0].cards[0].example='CUSTOM EXAMPLE';a.api.jp.saveJapaneseCourse(c,email);assert.equal(env.tab().api.jp.getJapaneseCourses(email)[0].lessons[0].cards[0].example,'CUSTOM EXAMPLE')});
 test('JP full course deletion is not undone by automatic seeding',()=>{const env=browser(),a=env.tab();const c=course(a.api),email=a.api.jp.SUPER_ADMIN_EMAIL;a.api.jp.saveJapaneseCourse(c,email);a.api.jp.deleteJapaneseCourse(c.id,email);assert.equal(env.tab().api.jp.getJapaneseCourses(email).some(x=>x.id===c.id),false)});
 test('Sync bus: one delivery despite BroadcastChannel + storage',()=>{const env=browser(),a=env.tab(),b=env.tab();let count=0;b.api.bus.realtimeSync.subscribeKey('JP_FLASHCARD','lesson',()=>count++);a.api.bus.realtimeSync.broadcast('JP_FLASHCARD','lesson',0,{masteredIds:['word']});assert.equal(count,1)});
 test('Sync bus: refocusing does not replay stale saved mastery',()=>{const env=browser(),a=env.tab(),b=env.tab();let count=0;b.api.bus.realtimeSync.subscribeKey('JP_FLASHCARD','lesson',()=>count++);a.api.bus.realtimeSync.broadcast('JP_FLASHCARD','lesson',0,{masteredIds:['word']});const before=count;b.window.dispatchEvent({type:'focus'});assert.equal(count,before)});
 test('Sync bus: a remote old event cannot replace a newer local change',()=>{const env=browser(),a=env.tab(),b=env.tab();b.api.bus.realtimeSync.broadcast('JP_FLASHCARD','lesson',0,{masteredIds:[]},200);a.api.bus.realtimeSync.broadcast('JP_FLASHCARD','lesson',0,{masteredIds:['old']},100);assert.equal(b.api.bus.realtimeSync.getLatestState('JP_FLASHCARD','lesson').data.masteredIds.length,0)});
 test('MCQ CRUD is visible to new tab: add/edit/delete',()=>{const env=browser(),a=env.tab(),b=env.tab();const q={id:'test-quiz',title:'A',description:'',subject:'Test',topic:'',questions:[],timesCompleted:0};a.api.store.saveQuiz(q);assert.equal(b.api.store.getQuizzes()[0].title,'A');a.api.store.saveQuiz({...q,title:'B'});assert.equal(b.api.store.getQuizzes()[0].title,'B');a.api.store.deleteQuiz(q.id);assert.equal(b.api.store.getQuizzes().length,0)});
 test('Vocabulary CRUD is visible in new tab',()=>{const env=browser(),a=env.tab(),b=env.tab();a.api.vocab.saveStarredWords([{id:'word',word:'one',translation:'một'}]);assert.equal(b.api.vocab.getStarredWords()[0].translation,'một');a.api.vocab.saveStarredWords([{id:'word',word:'one',translation:'số một'}]);assert.equal(b.api.vocab.getStarredWords()[0].translation,'số một');a.api.vocab.saveStarredWords([]);assert.equal(b.api.vocab.getStarredWords().length,0)});
 test('Study progress: old cloud snapshot must not undo current local mastery',()=>{const env=browser(),a=env.tab();a.api.progress.saveFlashcardProgress('lesson',{currentIndex:0,masteredIds:['new']});a.api.progress.updateStudyProgressFromCloud({'jp_progress_flashcard_lesson':{currentIndex:0,masteredIds:[],savedAt:'2000-01-01T00:00:00.000Z'}});assert.equal(a.api.progress.getFlashcardProgress('lesson').masteredIds.length,1)});
 test('Mounted JP course observer refreshes on add/edit/mastery/delete in another tab',()=>{const env=browser(),a=env.tab(),b=env.tab();const email=a.api.jp.SUPER_ADMIN_EMAIL;let visible=[];b.api.events.subscribeStorageKeys(k=>k===b.api.jp.getCoursesStorageKey(email),()=>visible=b.api.jp.getJapaneseCourses(email));const c=course(a.api);a.api.jp.saveJapaneseCourse(c,email);assert.equal(visible.length,1);c.title='edited';c.lessons[0].cards[0].mastered=true;a.api.jp.saveJapaneseCourse(c,email);assert.equal(visible[0].title,'edited');assert.equal(visible[0].lessons[0].cards[0].mastered,true);a.api.jp.deleteJapaneseCourse(c.id,email);assert.equal(visible.length,0)});
 test('Mounted MCQ observer refreshes on add/edit/delete',()=>{const env=browser(),a=env.tab(),b=env.tab();let visible=[];b.api.events.subscribeStorageKeys(k=>k.startsWith('mcq_master_quizzes_'),()=>visible=b.api.store.getQuizzes());const q={id:'q',title:'one',questions:[]};a.api.store.saveQuiz(q);assert.equal(visible[0].title,'one');a.api.store.saveQuiz({...q,title:'two'});assert.equal(visible[0].title,'two');a.api.store.deleteQuiz('q');assert.equal(visible.length,0)});
 test('Same-tab storage observer receives course mutations',()=>{const env=browser(),a=env.tab();let count=0;a.api.events.subscribeStorageKeys(k=>k===a.api.jp.getCoursesStorageKey(a.api.jp.SUPER_ADMIN_EMAIL),()=>count++);a.api.jp.saveJapaneseCourse(course(a.api),a.api.jp.SUPER_ADMIN_EMAIL);assert.equal(count,1)});
 test('Removing a storage subscription stops updates',()=>{const env=browser(),a=env.tab(),b=env.tab();let count=0;const stop=b.api.events.subscribeStorageKeys(()=>true,()=>count++);stop();a.storage.setItem('x','y');assert.equal(count,0)});
 test('Cloud course update preserves locally newer mastery',()=>{const env=browser(),a=env.tab(),email=a.api.jp.SUPER_ADMIN_EMAIL;const c=course(a.api);c.lessons[0].cards[0].mastered=true;a.api.jp.saveJapaneseCourse(c,email);const old=course(a.api);old.updatedAt='2000-01-01T00:00:00.000Z';const merged=a.api.jp.reconcileJapaneseCoursesFromCloud([old],email);assert.equal(merged[0].lessons[0].cards[0].mastered,true)});
 test('Cloud course newer unmark is applied rather than unioned with old mastery',()=>{const env=browser(),a=env.tab(),email=a.api.jp.SUPER_ADMIN_EMAIL;const c=course(a.api);c.lessons[0].cards[0].mastered=true;a.api.jp.saveJapaneseCourse(c,email);const remote=course(a.api);remote.updatedAt='2099-01-01T00:00:00.000Z';remote.lessons[0].cards[0].mastered=false;assert.equal(a.api.jp.reconcileJapaneseCoursesFromCloud([remote],email)[0].lessons[0].cards[0].mastered,false)});
 test('Cloud deletion closes the course and remains deleted on new tab',()=>{const env=browser(),a=env.tab(),email=a.api.jp.SUPER_ADMIN_EMAIL;const c=course(a.api);a.api.jp.saveJapaneseCourse(c,email);a.api.jp.reconcileJapaneseCoursesFromCloud([{id:c.id,deletedAt:'2099-01-01T00:00:00.000Z',updatedAt:'2099-01-01T00:00:00.000Z'}],email);assert.equal(env.tab().api.jp.getJapaneseCourses(email).length,0)});
 test('Stale tombstone does not remove a newer explicit restoration',()=>{const env=browser(),a=env.tab(),email=a.api.jp.SUPER_ADMIN_EMAIL;const c=course(a.api);a.api.jp.saveJapaneseCourse(c,email);assert.equal(a.api.jp.reconcileJapaneseCoursesFromCloud([{id:c.id,deletedAt:'2000-01-01T00:00:00.000Z'}],email).length,1)});
 test('Cloud accepts restored empty mastery arrays at index zero',()=>{const env=browser(),a=env.tab();a.api.progress.saveFlashcardProgress('lesson',{currentIndex:0,masteredIds:['old']});a.api.progress.updateStudyProgressFromCloud({'jp_progress_flashcard_lesson':{currentIndex:0,masteredIds:[],savedAt:'2099-01-01T00:00:00.000Z'}});assert.equal(a.api.progress.getFlashcardProgress('lesson').masteredIds.length,0)});
 test('Typing, multi-choice and Kanji progress persist across tabs including index zero',()=>{const env=browser(),a=env.tab(),b=env.tab();a.api.progress.saveTypingProgress('lesson',{currentIndex:0,score:2,seconds:10,wrongCardIds:['x'],inputVal:'かな'});assert.equal(b.api.progress.getTypingProgress('lesson').inputVal,'かな');a.api.progress.saveMultiChoiceProgress('lesson',{currentIndex:0,score:1,streak:1,seconds:10,missedCardIds:[]});assert.equal(b.api.progress.getMultiChoiceProgress('lesson').score,1);a.api.progress.saveKanjiFlashcardProgress('lesson',{currentIndex:0,masteredIds:['k']});assert.equal(b.api.progress.getKanjiFlashcardProgress('lesson').masteredIds[0],'k')});
 test('Course data is isolated by account',()=>{const env=browser(),a=env.tab();const c=course(a.api);c.id='custom';c.code='CUSTOM';a.api.jp.saveJapaneseCourse(c,'a@example.invalid');assert.equal(a.api.jp.getJapaneseCourses('b@example.invalid').length,0)});
 test('Newer remote restoration clears an older course deletion marker',()=>{const env=browser(),a=env.tab(),email=a.api.jp.SUPER_ADMIN_EMAIL;const c=course(a.api);a.api.jp.saveJapaneseCourse(c,email);a.api.jp.deleteJapaneseCourse(c.id,email);c.updatedAt='2099-01-01T00:00:00.000Z';assert.equal(a.api.jp.reconcileJapaneseCoursesFromCloud([c],email).length,1)});
 test('Two distinct changes in the same millisecond are both delivered once',()=>{const env=browser(),a=env.tab(),b=env.tab();let count=0;b.api.bus.realtimeSync.subscribeKey('JP_FLASHCARD','lesson',()=>count++);a.api.bus.realtimeSync.broadcast('JP_FLASHCARD','lesson',0,{masteredIds:['a']},500);a.api.bus.realtimeSync.broadcast('JP_FLASHCARD','lesson',0,{masteredIds:[]},500);assert.equal(count,2);assert.equal(b.api.bus.realtimeSync.getLatestState('JP_FLASHCARD','lesson').data.masteredIds.length,0)});
 test('MCQ mastery changes refresh the quiz conflict timestamp',()=>{const env=browser(),a=env.tab();const q={id:'qa',title:'QA',updatedAt:'2000-01-01T00:00:00Z',questions:[{id:'a',mastered:true}]};a.api.store.saveQuizzes([q]);a.api.store.markQuestionMastered('qa','a',false);const saved=a.api.store.getQuizzes()[0];assert.equal(saved.questions[0].mastered,false);assert.notEqual(saved.updatedAt,q.updatedAt)});
 for(const c of cases)console.log(`${c.status} ${c.name}${c.error?'\n  '+c.error:''}`);
 const report={date:new Date().toISOString(),root,mode:'isolated Node VM tabs; Firebase mocked; no production data accessed',passed:cases.filter(c=>c.status==='PASS').length,failed:cases.filter(c=>c.status==='FAIL').length,cases};fs.writeFileSync(path.join(root,'test-results/sync-regression.json'),JSON.stringify(report,null,2));process.exitCode=report.failed?1:0;
})();
