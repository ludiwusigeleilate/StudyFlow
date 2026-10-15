package com.studyflow.mobile;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(StudyFlowNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
