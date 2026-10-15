const fs=require('node:fs'),xcode=require('xcode');
const filename='ios/App/App.xcodeproj/project.pbxproj',project=xcode.project(filename);project.parseSync();
const existing=Object.entries(project.pbxNativeTargetSection()).find(([id,t])=>!id.endsWith('_comment')&&t.name==='"StudyFlowWidget"');
if(!existing){
 const target=project.addTarget('StudyFlowWidget','app_extension','StudyFlowWidget','com.studyflow.mobile.widget');
 project.addBuildPhase([],'PBXSourcesBuildPhase','Sources',target.uuid);
 project.addBuildPhase([],'PBXFrameworksBuildPhase','Frameworks',target.uuid);
 project.addBuildPhase([],'PBXResourcesBuildPhase','Resources',target.uuid);
 const group=project.addPbxGroup([],'StudyFlowWidget','StudyFlowWidget');
 project.addToPbxGroup(group.uuid,project.getFirstProject().firstProject.mainGroup);
 project.addSourceFile('StudyFlowWidget/StudyFlowWidget.swift',{target:target.uuid},group.uuid);
 // The group's path supplies the directory, so the file uses its basename.
 const files=project.pbxFileReferenceSection();for(const [id,file] of Object.entries(files))if(!id.endsWith('_comment')&&file.path==='StudyFlowWidget/StudyFlowWidget.swift')file.path='StudyFlowWidget.swift';
 for(const [id,config] of Object.entries(project.pbxXCBuildConfigurationSection())){
  if(id.endsWith('_comment'))continue;const settings=config.buildSettings;
  if(settings.PRODUCT_NAME==='"StudyFlowWidget"')Object.assign(settings,{SWIFT_VERSION:'5.0',IPHONEOS_DEPLOYMENT_TARGET:'16.0',TARGETED_DEVICE_FAMILY:'"1,2"',MARKETING_VERSION:'1.5.0',CURRENT_PROJECT_VERSION:'1',CODE_SIGN_STYLE:'Automatic',CODE_SIGN_ENTITLEMENTS:'StudyFlowWidget/StudyFlowWidget.entitlements',APPLICATION_EXTENSION_API_ONLY:'YES',GENERATE_INFOPLIST_FILE:'NO',SDKROOT:'iphoneos'});
  else if(settings.PRODUCT_BUNDLE_IDENTIFIER==='com.studyflow.mobile')Object.assign(settings,{CODE_SIGN_ENTITLEMENTS:'App/App.entitlements',MARKETING_VERSION:'1.5.0',IPHONEOS_DEPLOYMENT_TARGET:'16.0'});
 }
 fs.writeFileSync(filename,project.writeSync());
}
