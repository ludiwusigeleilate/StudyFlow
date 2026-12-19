package com.studyflow.mobile;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "StudyFlowNative")
public class StudyFlowNativePlugin extends Plugin {
    private Records records;
    @Override public void load() { records = new Records(getContext()); }
    private String checkedKey(PluginCall call) {
        String key=call.getString("key");
        if(key==null||!key.matches("[A-Za-z0-9_:.\\-]{1,180}"))throw new IllegalArgumentException("Invalid storage key");
        return key;
    }
    @PluginMethod public void get(PluginCall call) {
        try(Cursor c=records.getReadableDatabase().rawQuery("SELECT value FROM records WHERE key=?",new String[]{checkedKey(call)})) {
            JSObject out=new JSObject();out.put("value",c.moveToFirst()?c.getString(0):org.json.JSONObject.NULL);call.resolve(out);
        }catch(Exception e){call.reject("Cannot read local database",e);}
    }
    @PluginMethod public void set(PluginCall call) {
        try {
            String key=checkedKey(call),value=call.getString("value");if(value==null||value.length()>40_000_000)throw new IllegalArgumentException("Record too large");
            new org.json.JSONObject(value);
            ContentValues row=new ContentValues();row.put("key",key);row.put("value",value);
            if(records.getWritableDatabase().insertWithOnConflict("records",null,row,SQLiteDatabase.CONFLICT_REPLACE)<0)throw new IllegalStateException("Cannot persist local record");call.resolve();
        }catch(Exception e){call.reject("Cannot save local database",e);}
    }
    @PluginMethod public void remove(PluginCall call) {
        try{records.getWritableDatabase().delete("records","key=?",new String[]{checkedKey(call)});call.resolve();}catch(Exception e){call.reject("Cannot delete local record",e);}
    }
    private SecretKey secureKey() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
        String alias="StudyFlowCredentialsV1";
        if(!store.containsAlias(alias)) {
            KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());generator.generateKey();
        }
        return (SecretKey)store.getKey(alias,null);
    }
    @PluginMethod public void secureGet(PluginCall call) {
        try {
            String key=checkedKey(call),raw=getContext().getSharedPreferences("secure",Context.MODE_PRIVATE).getString(key,null);
            JSObject result=new JSObject();
            if(raw==null)result.put("value",org.json.JSONObject.NULL);
            else {
                String[] parts=raw.split(":",2);Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE,secureKey(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
                cipher.updateAAD(key.getBytes(StandardCharsets.UTF_8));
                result.put("value",new String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8));
            }
            call.resolve(result);
        }catch(Exception e){call.reject("Secure storage is unavailable; existing credentials were not overwritten",e);}
    }
    @PluginMethod public void secureSet(PluginCall call) {
        try {
            String key=checkedKey(call),value=call.getString("value");SharedPreferences.Editor edit=getContext().getSharedPreferences("secure",Context.MODE_PRIVATE).edit();
            if(value==null)edit.remove(key);
            else {
                if(value.length()>20000)throw new IllegalArgumentException("Credential too large");
                Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,secureKey());cipher.updateAAD(key.getBytes(StandardCharsets.UTF_8));
                String encoded=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);edit.putString(key,encoded);
            }
            if(!edit.commit())throw new IllegalStateException("Cannot persist credentials");call.resolve();
        }catch(Exception e){call.reject("Cannot save secure credentials",e);}
    }
    @PluginMethod public void widget(PluginCall call) {
        try {
            String summary=call.getString("summary","{}");new org.json.JSONObject(summary);
            if(!getContext().getSharedPreferences("widget",Context.MODE_PRIVATE).edit().putString("summary",summary).commit())throw new IllegalStateException("Cannot save widget data");
            AppWidgetManager manager=AppWidgetManager.getInstance(getContext());
            StudyFlowWidget.updateAll(getContext(),manager);call.resolve();
        }catch(Exception e){call.reject("Cannot update home widget",e);}
    }
    private JSObject homeWidgetStatus(AppWidgetManager manager, ComponentName provider) {
        boolean available = false;
        for (android.appwidget.AppWidgetProviderInfo info : manager.getInstalledProviders()) {
            if (provider.equals(info.provider)) {
                available = true;
                break;
            }
        }
        JSObject status = new JSObject();
        status.put("available", available);
        status.put("installedCount", manager.getAppWidgetIds(provider).length);
        status.put("supported", Build.VERSION.SDK_INT >= 26 && manager.isRequestPinAppWidgetSupported());
        return status;
    }
    @PluginMethod public void widgetStatus(PluginCall call) {
        try {
            call.resolve(homeWidgetStatus(AppWidgetManager.getInstance(getContext()),
                new ComponentName(getContext(), StudyFlowWidget.class)));
        } catch (Exception e) {
            call.reject("Cannot read home widget status", e);
        }
    }
    @PluginMethod public void openHomeScreen(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                Intent home = new Intent(Intent.ACTION_MAIN);
                home.addCategory(Intent.CATEGORY_HOME);
                getActivity().startActivity(home);
                call.resolve();
            } catch (Exception e) {
                call.reject("Cannot open home screen", e);
            }
        });
    }
    @PluginMethod public void pinWidget(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
                ComponentName provider = new ComponentName(getContext(), StudyFlowWidget.class);
                JSObject result = homeWidgetStatus(manager, provider);
                boolean requested = Build.VERSION.SDK_INT >= 26
                    && result.optBoolean("supported")
                    && manager.requestPinAppWidget(provider, null, null);
                result.put("requested", requested);
                call.resolve(result);
            }catch(Exception e){call.reject("Cannot request home widget",e);}
        });
    }
    static class Records extends SQLiteOpenHelper {
        Records(Context context){super(context,"studyflow-mobile.sqlite",null,1);}
        @Override public void onCreate(SQLiteDatabase db){db.execSQL("CREATE TABLE records (key TEXT PRIMARY KEY NOT NULL,value TEXT NOT NULL)");}
        @Override public void onUpgrade(SQLiteDatabase db,int before,int after){throw new IllegalStateException("Unknown database migration");}
    }
}
