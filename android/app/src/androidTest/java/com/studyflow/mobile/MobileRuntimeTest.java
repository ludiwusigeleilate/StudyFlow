package com.studyflow.mobile;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

@RunWith(AndroidJUnit4.class)
public class MobileRuntimeTest {
    private String js(ActivityScenario<MainActivity> scenario,String source) throws Exception {
        CountDownLatch latch=new CountDownLatch(1);AtomicReference<String> value=new AtomicReference<>();
        scenario.onActivity(activity->activity.getBridge().getWebView().evaluateJavascript(source,result->{value.set(result);latch.countDown();}));
        assertTrue("JavaScript evaluation timed out",latch.await(10,TimeUnit.SECONDS));return value.get();
    }
    private void waitFor(ActivityScenario<MainActivity> scenario,String source) throws Exception {
        long end=System.currentTimeMillis()+30000;
        while(System.currentTimeMillis()<end){if("true".equals(js(scenario,source)))return;Thread.sleep(100);}
        fail("Runtime condition timed out: "+source);
    }
    @Test public void sqliteRestartSecureVaultAndWidget() throws Exception {
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)) {
            waitFor(scenario,"!!window.studyflowDesktop && !!document.querySelector('.native-page')");
            assertEquals("\"mobile\"",js(scenario,"window.studyflowDesktop.platform"));
            js(scenario,"(async()=>{try{const bridge=window.studyflowDesktop;const loaded=await bridge.loadData();const day=new Date().toLocaleDateString('sv-SE');const canvas=document.createElement('canvas');canvas.width=24;canvas.height=16;const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,24,16);const image=canvas.toDataURL('image/jpeg');const snapshot={...loaded.data,goals:[{id:88,title:'专业课目标',subject:'专业课',deadline:'2028-12-23',description:'',chapters:[{id:'chapter1',title:'第一章',done:false}]}],exams:[{id:99,title:'模拟考试',subject:'专业课',date:day,maxScore:100,score:80,duration:60,losses:[{id:'loss1',topic:'概念',reason:'概念不清',points:20}]}],notes:[{id:66,type:'note',subject:'专业课',title:'图片笔记',content:'',updated:day,attachments:[{id:'photo1',name:'native.jpg',data:image,width:24,height:16}]}],settings:{...loaded.data.settings,studyTimetable:{windows:[{id:'study1',label:'晚间',kind:'study',weekdays:[1,2,3,4,5],start:'19:00',end:'22:00'}]}},subjects:['专业课'],tasks:[{id:77,goalId:88,chapterId:'chapter1',title:'Android SQLite 重启验证',subject:'专业课',minutes:30,actual:0,done:false,priority:'中',due:day,start:'',end:'',checklist:[]}],examDate:'2028-12-23'};const saved=await bridge.saveData(snapshot,loaded.data,loaded.workspaceId);if(!saved.ok)throw Error(saved.error);const key=await bridge.configureAI({provider:'zhipu',apiKey:'native-fixture-only-123456',remember:true});if(!key.ok)throw Error(key.error);await bridge.workspaceCheckpoint('native-test');window.__nativeTest={ok:true};}catch(e){window.__nativeTest={ok:false,error:e.message};}})();");
            waitFor(scenario,"!!window.__nativeTest");assertEquals("true",js(scenario,"window.__nativeTest.ok"));
            scenario.recreate();waitFor(scenario,"!!window.studyflowDesktop && !!document.querySelector('.native-page')");
            js(scenario,"(async()=>{try{const b=window.studyflowDesktop,data=await b.loadData(),ai=await b.aiStatus(),backups=await b.workspaceListBackups();window.__restored={ok:data.data.tasks.some(t=>t.id===77&&t.goalId===88&&t.chapterId==='chapter1')&&data.data.goals[0].chapters[0].title==='第一章'&&data.data.exams[0].losses[0].points===20&&data.data.notes[0].attachments[0].data.startsWith('data:image/jpeg;base64,')&&data.data.settings.studyTimetable.windows[0].start==='19:00'&&ai.providers.zhipu.configured&&backups.items.length>0};await b.configureAI({provider:'zhipu',clear:true});}catch(e){window.__restored={ok:false,error:e.message};}})();");
            waitFor(scenario,"!!window.__restored");assertEquals("true",js(scenario,"window.__restored.ok"));
            scenario.onActivity(activity->{String summary=activity.getSharedPreferences("widget",0).getString("summary","");assertTrue(summary.contains("Android SQLite"));assertFalse(summary.contains("native-fixture-only"));});
        }
    }
}
