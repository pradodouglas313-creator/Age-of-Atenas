gdjs.morteCode = {};
gdjs.morteCode.localVariables = [];
gdjs.morteCode.idToCallbackMap = new Map();
gdjs.morteCode.GDNewSpriteObjects1= [];
gdjs.morteCode.GDNewSpriteObjects2= [];
gdjs.morteCode.GDNewTextObjects1= [];
gdjs.morteCode.GDNewTextObjects2= [];
gdjs.morteCode.GDNewText2Objects1= [];
gdjs.morteCode.GDNewText2Objects2= [];
gdjs.morteCode.GDGladiadorObjects1= [];
gdjs.morteCode.GDGladiadorObjects2= [];
gdjs.morteCode.GDpilarObjects1= [];
gdjs.morteCode.GDpilarObjects2= [];
gdjs.morteCode.GDNewTiledSpriteObjects1= [];
gdjs.morteCode.GDNewTiledSpriteObjects2= [];
gdjs.morteCode.GDcolunaObjects1= [];
gdjs.morteCode.GDcolunaObjects2= [];
gdjs.morteCode.GDcoracaoObjects1= [];
gdjs.morteCode.GDcoracaoObjects2= [];
gdjs.morteCode.GDcabeca_9595guerreiroObjects1= [];
gdjs.morteCode.GDcabeca_9595guerreiroObjects2= [];
gdjs.morteCode.GDNewSprite7Objects1= [];
gdjs.morteCode.GDNewSprite7Objects2= [];
gdjs.morteCode.GDIron_9595HelmetObjects1= [];
gdjs.morteCode.GDIron_9595HelmetObjects2= [];
gdjs.morteCode.GDApple2Objects1= [];
gdjs.morteCode.GDApple2Objects2= [];
gdjs.morteCode.GDtxt_9595macaObjects1= [];
gdjs.morteCode.GDtxt_9595macaObjects2= [];
gdjs.morteCode.GDslotObjects1= [];
gdjs.morteCode.GDslotObjects2= [];
gdjs.morteCode.GDAppleObjects1= [];
gdjs.morteCode.GDAppleObjects2= [];
gdjs.morteCode.GDinventario_9595txtObjects1= [];
gdjs.morteCode.GDinventario_9595txtObjects2= [];
gdjs.morteCode.GDtabObjects1= [];
gdjs.morteCode.GDtabObjects2= [];


gdjs.morteCode.eventsList0 = function(runtimeScene) {

{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "f");
if (isConditionTrue_0) {
{gdjs.evtTools.runtimeScene.replaceScene(runtimeScene, "jogo_Mara", false);
}
}

}


};gdjs.morteCode.eventsList1 = function(runtimeScene) {

{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.runtimeScene.doesSceneExist(runtimeScene, "boss_figth");
if (isConditionTrue_0) {
isConditionTrue_0 = false;
{let isConditionTrue_1 = false;
isConditionTrue_1 = false;
isConditionTrue_1 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "f");
isConditionTrue_0 = isConditionTrue_1;
}
}
if (isConditionTrue_0) {
{gdjs.evtTools.runtimeScene.pushScene(runtimeScene, "boss_figth");
}

{ //Subevents
gdjs.morteCode.eventsList0(runtimeScene);} //End of subevents
}

}


};

gdjs.morteCode.func = function(runtimeScene) {
runtimeScene.getOnceTriggers().startNewFrame();

gdjs.morteCode.GDNewSpriteObjects1.length = 0;
gdjs.morteCode.GDNewSpriteObjects2.length = 0;
gdjs.morteCode.GDNewTextObjects1.length = 0;
gdjs.morteCode.GDNewTextObjects2.length = 0;
gdjs.morteCode.GDNewText2Objects1.length = 0;
gdjs.morteCode.GDNewText2Objects2.length = 0;
gdjs.morteCode.GDGladiadorObjects1.length = 0;
gdjs.morteCode.GDGladiadorObjects2.length = 0;
gdjs.morteCode.GDpilarObjects1.length = 0;
gdjs.morteCode.GDpilarObjects2.length = 0;
gdjs.morteCode.GDNewTiledSpriteObjects1.length = 0;
gdjs.morteCode.GDNewTiledSpriteObjects2.length = 0;
gdjs.morteCode.GDcolunaObjects1.length = 0;
gdjs.morteCode.GDcolunaObjects2.length = 0;
gdjs.morteCode.GDcoracaoObjects1.length = 0;
gdjs.morteCode.GDcoracaoObjects2.length = 0;
gdjs.morteCode.GDcabeca_9595guerreiroObjects1.length = 0;
gdjs.morteCode.GDcabeca_9595guerreiroObjects2.length = 0;
gdjs.morteCode.GDNewSprite7Objects1.length = 0;
gdjs.morteCode.GDNewSprite7Objects2.length = 0;
gdjs.morteCode.GDIron_9595HelmetObjects1.length = 0;
gdjs.morteCode.GDIron_9595HelmetObjects2.length = 0;
gdjs.morteCode.GDApple2Objects1.length = 0;
gdjs.morteCode.GDApple2Objects2.length = 0;
gdjs.morteCode.GDtxt_9595macaObjects1.length = 0;
gdjs.morteCode.GDtxt_9595macaObjects2.length = 0;
gdjs.morteCode.GDslotObjects1.length = 0;
gdjs.morteCode.GDslotObjects2.length = 0;
gdjs.morteCode.GDAppleObjects1.length = 0;
gdjs.morteCode.GDAppleObjects2.length = 0;
gdjs.morteCode.GDinventario_9595txtObjects1.length = 0;
gdjs.morteCode.GDinventario_9595txtObjects2.length = 0;
gdjs.morteCode.GDtabObjects1.length = 0;
gdjs.morteCode.GDtabObjects2.length = 0;

gdjs.morteCode.eventsList1(runtimeScene);
gdjs.morteCode.GDNewSpriteObjects1.length = 0;
gdjs.morteCode.GDNewSpriteObjects2.length = 0;
gdjs.morteCode.GDNewTextObjects1.length = 0;
gdjs.morteCode.GDNewTextObjects2.length = 0;
gdjs.morteCode.GDNewText2Objects1.length = 0;
gdjs.morteCode.GDNewText2Objects2.length = 0;
gdjs.morteCode.GDGladiadorObjects1.length = 0;
gdjs.morteCode.GDGladiadorObjects2.length = 0;
gdjs.morteCode.GDpilarObjects1.length = 0;
gdjs.morteCode.GDpilarObjects2.length = 0;
gdjs.morteCode.GDNewTiledSpriteObjects1.length = 0;
gdjs.morteCode.GDNewTiledSpriteObjects2.length = 0;
gdjs.morteCode.GDcolunaObjects1.length = 0;
gdjs.morteCode.GDcolunaObjects2.length = 0;
gdjs.morteCode.GDcoracaoObjects1.length = 0;
gdjs.morteCode.GDcoracaoObjects2.length = 0;
gdjs.morteCode.GDcabeca_9595guerreiroObjects1.length = 0;
gdjs.morteCode.GDcabeca_9595guerreiroObjects2.length = 0;
gdjs.morteCode.GDNewSprite7Objects1.length = 0;
gdjs.morteCode.GDNewSprite7Objects2.length = 0;
gdjs.morteCode.GDIron_9595HelmetObjects1.length = 0;
gdjs.morteCode.GDIron_9595HelmetObjects2.length = 0;
gdjs.morteCode.GDApple2Objects1.length = 0;
gdjs.morteCode.GDApple2Objects2.length = 0;
gdjs.morteCode.GDtxt_9595macaObjects1.length = 0;
gdjs.morteCode.GDtxt_9595macaObjects2.length = 0;
gdjs.morteCode.GDslotObjects1.length = 0;
gdjs.morteCode.GDslotObjects2.length = 0;
gdjs.morteCode.GDAppleObjects1.length = 0;
gdjs.morteCode.GDAppleObjects2.length = 0;
gdjs.morteCode.GDinventario_9595txtObjects1.length = 0;
gdjs.morteCode.GDinventario_9595txtObjects2.length = 0;
gdjs.morteCode.GDtabObjects1.length = 0;
gdjs.morteCode.GDtabObjects2.length = 0;


return;

}

gdjs['morteCode'] = gdjs.morteCode;
