package com.studyflow.mobile;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;

public class StudyFlowWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context context,AppWidgetManager manager,int[] ids){for(int id:ids)update(context,manager,id);}
    public static void updateAll(Context context,AppWidgetManager manager){for(int id:manager.getAppWidgetIds(new ComponentName(context,StudyFlowWidget.class)))update(context,manager,id);}
    static void update(Context context,AppWidgetManager manager,int widgetId){
        RemoteViews view=new RemoteViews(context.getPackageName(),R.layout.studyflow_widget);
        JSONObject summary;
        try{summary=new JSONObject(context.getSharedPreferences("widget",Context.MODE_PRIVATE).getString("summary","{}"));}catch(Exception e){summary=new JSONObject();}
        String workspace=summary.optString("workspaceId","guest");String today=new SimpleDateFormat("yyyy-MM-dd",Locale.US).format(Calendar.getInstance().getTime());
        String exam=summary.optString("examDate","");String countdown="官方考研日期待公布";
        try {
            SimpleDateFormat format=new SimpleDateFormat("yyyy-MM-dd",Locale.US);format.setTimeZone(TimeZone.getTimeZone("UTC"));format.setLenient(false);
            long days=(format.parse(exam).getTime()-format.parse(today).getTime())/86400000L;
            countdown=days>0?"距考研 "+days+" 天":days==0?"今天考试":"考试已结束";
            if(summary.optBoolean("examDateEstimated",false))countdown=days>0?"预计距考研 "+days+" 天":days==0?"预计考研日":"参考日期已过";
        }catch(Exception ignored){}
        view.setTextViewText(R.id.widget_countdown,summary.optBoolean("examEnabled",!exam.isEmpty())?countdown:"今日待办");
        JSONArray tasks=summary.optJSONArray("pendingTasks");StringBuilder text=new StringBuilder();int count=0;
        if(tasks!=null)for(int pass=0;pass<2;pass++)for(int i=0;i<tasks.length();i++){
            JSONObject task=tasks.optJSONObject(i);
            if(task==null)continue;
            int day=task.optString("due","9999").compareTo(today);
            if(pass==0?day!=0:day>=0)continue;
            if(count++<4){
                if(text.length()>0)text.append("\n");
                text.append(day==0?"• ":"逾期 · ").append(task.optString("title").replace('\n',' '));
            }
        }
        if(today.equals(summary.optString("today")))count=summary.optInt("pendingCount",count);
        view.setTextViewText(R.id.widget_tasks,text.length()>0?text.toString():"暂无待办，打开研序查看安排");
        view.setTextViewText(R.id.widget_status,count>4?"还有 "+(count-4)+" 项 · 点击查看":"任务来自上次保存 · 点击打开");
        Intent intent=new Intent(context,MainActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse("studyflow://home?workspaceId="+Uri.encode(workspace))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending=PendingIntent.getActivity(context,widgetId,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        view.setOnClickPendingIntent(R.id.widget_root,pending);manager.updateAppWidget(widgetId,view);
    }
}
