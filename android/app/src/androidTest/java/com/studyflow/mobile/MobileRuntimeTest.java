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
            js(scenario,"(async()=>{try{const bridge=window.studyflowDesktop;const loaded=await bridge.loadData();const day=new Date().toLocaleDateString('sv-SE');const snapshot={...loaded.data,subjects:['专业课'],tasks:[{id:77,title:'Android SQLite 重启验证',subject:'专业课',minutes:30,actual:0,done:false,priority:'中',due:day,start:'',end:'',checklist:[]}],examDate:'2028-12-23'};const saved=await bridge.saveData(snapshot,loaded.data,loaded.workspaceId);if(!saved.ok)throw Error(saved.error);const key=await bridge.configureAI({provider:'zhipu',apiKey:'native-fixture-only-123456',remember:true});if(!key.ok)throw Error(key.error);await bridge.workspaceCheckpoint('native-test');window.__nativeTest={ok:true};}catch(e){window.__nativeTest={ok:false,error:e.message};}})();");
            waitFor(scenario,"!!window.__nativeTest");assertEquals("true",js(scenario,"window.__nativeTest.ok"));
            scenario.recreate();waitFor(scenario,"!!window.studyflowDesktop && !!document.querySelector('.native-page')");
            js(scenario,"(async()=>{try{const b=window.studyflowDesktop,data=await b.loadData(),ai=await b.aiStatus(),backups=await b.workspaceListBackups();window.__restored={ok:data.data.tasks.some(t=>t.id===77)&&ai.providers.zhipu.configured&&backups.items.length>0};await b.configureAI({provider:'zhipu',clear:true});}catch(e){window.__restored={ok:false,error:e.message};}})();");
            waitFor(scenario,"!!window.__restored");assertEquals("true",js(scenario,"window.__restored.ok"));
            scenario.onActivity(activity->{String summary=activity.getSharedPreferences("widget",0).getString("summary","");assertTrue(summary.contains("Android SQLite"));assertFalse(summary.contains("native-fixture-only"));});
        }
    }
}
