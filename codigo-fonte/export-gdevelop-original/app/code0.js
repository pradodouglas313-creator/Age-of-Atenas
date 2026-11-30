gdjs.tela_95inicioCode = {};
gdjs.tela_95inicioCode.localVariables = [];
gdjs.tela_95inicioCode.idToCallbackMap = new Map();
gdjs.tela_95inicioCode.GDNewPanelSpriteObjects1= [];
gdjs.tela_95inicioCode.GDNewPanelSpriteObjects2= [];
gdjs.tela_95inicioCode.GDNewTextObjects1= [];
gdjs.tela_95inicioCode.GDNewTextObjects2= [];
gdjs.tela_95inicioCode.GDNewSpriteObjects1= [];
gdjs.tela_95inicioCode.GDNewSpriteObjects2= [];
gdjs.tela_95inicioCode.GDNewText2Objects1= [];
gdjs.tela_95inicioCode.GDNewText2Objects2= [];
gdjs.tela_95inicioCode.GDGladiadorObjects1= [];
gdjs.tela_95inicioCode.GDGladiadorObjects2= [];
gdjs.tela_95inicioCode.GDpilarObjects1= [];
gdjs.tela_95inicioCode.GDpilarObjects2= [];
gdjs.tela_95inicioCode.GDNewTiledSpriteObjects1= [];
gdjs.tela_95inicioCode.GDNewTiledSpriteObjects2= [];
gdjs.tela_95inicioCode.GDcolunaObjects1= [];
gdjs.tela_95inicioCode.GDcolunaObjects2= [];
gdjs.tela_95inicioCode.GDcoracaoObjects1= [];
gdjs.tela_95inicioCode.GDcoracaoObjects2= [];
gdjs.tela_95inicioCode.GDcabeca_9595guerreiroObjects1= [];
gdjs.tela_95inicioCode.GDcabeca_9595guerreiroObjects2= [];
gdjs.tela_95inicioCode.GDNewSprite7Objects1= [];
gdjs.tela_95inicioCode.GDNewSprite7Objects2= [];
gdjs.tela_95inicioCode.GDIron_9595HelmetObjects1= [];
gdjs.tela_95inicioCode.GDIron_9595HelmetObjects2= [];
gdjs.tela_95inicioCode.GDApple2Objects1= [];
gdjs.tela_95inicioCode.GDApple2Objects2= [];
gdjs.tela_95inicioCode.GDtxt_9595macaObjects1= [];
gdjs.tela_95inicioCode.GDtxt_9595macaObjects2= [];
gdjs.tela_95inicioCode.GDslotObjects1= [];
gdjs.tela_95inicioCode.GDslotObjects2= [];
gdjs.tela_95inicioCode.GDAppleObjects1= [];
gdjs.tela_95inicioCode.GDAppleObjects2= [];
gdjs.tela_95inicioCode.GDinventario_9595txtObjects1= [];
gdjs.tela_95inicioCode.GDinventario_9595txtObjects2= [];
gdjs.tela_95inicioCode.GDtabObjects1= [];
gdjs.tela_95inicioCode.GDtabObjects2= [];


gdjs.tela_95inicioCode.mapOfGDgdjs_9546tela_959595inicioCode_9546GDNewSpriteObjects1Objects = Hashtable.newFrom({"NewSprite": gdjs.tela_95inicioCode.GDNewSpriteObjects1});
gdjs.tela_95inicioCode.mapOfGDgdjs_9546tela_959595inicioCode_9546GDNewSpriteObjects1Objects = Hashtable.newFrom({"NewSprite": gdjs.tela_95inicioCode.GDNewSpriteObjects1});
gdjs.tela_95inicioCode.eventsList0 = function(runtimeScene) {

{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.isMouseButtonPressed(runtimeScene, "Left");
if (isConditionTrue_0) {
{gdjs.evtTools.runtimeScene.pushScene(runtimeScene, "jogo_Mara");
}
}

}


{

gdjs.copyArray(runtimeScene.getObjects("NewSprite"), gdjs.tela_95inicioCode.GDNewSpriteObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.cursorOnObject(gdjs.tela_95inicioCode.mapOfGDgdjs_9546tela_959595inicioCode_9546GDNewSpriteObjects1Objects, runtimeScene, true, false);
if (isConditionTrue_0) {
/* Reuse gdjs.tela_95inicioCode.GDNewSpriteObjects1 */
gdjs.copyArray(runtimeScene.getObjects("NewText2"), gdjs.tela_95inicioCode.GDNewText2Objects1);
{for(var i = 0, len = gdjs.tela_95inicioCode.GDNewSpriteObjects1.length ;i < len;++i) {
    gdjs.tela_95inicioCode.GDNewSpriteObjects1[i].setColor("77;47;22");
}
}
{for(var i = 0, len = gdjs.tela_95inicioCode.GDNewText2Objects1.length ;i < len;++i) {
    gdjs.tela_95inicioCode.GDNewText2Objects1[i].setColor("255;255;255");
}
}
}

}


{

gdjs.copyArray(runtimeScene.getObjects("NewSprite"), gdjs.tela_95inicioCode.GDNewSpriteObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.cursorOnObject(gdjs.tela_95inicioCode.mapOfGDgdjs_9546tela_959595inicioCode_9546GDNewSpriteObjects1Objects, runtimeScene, true, true);
if (isConditionTrue_0) {
/* Reuse gdjs.tela_95inicioCode.GDNewSpriteObjects1 */
gdjs.copyArray(runtimeScene.getObjects("NewText2"), gdjs.tela_95inicioCode.GDNewText2Objects1);
{for(var i = 0, len = gdjs.tela_95inicioCode.GDNewSpriteObjects1.length ;i < len;++i) {
    gdjs.tela_95inicioCode.GDNewSpriteObjects1[i].setColor("255;255;255");
}
}
{for(var i = 0, len = gdjs.tela_95inicioCode.GDNewText2Objects1.length ;i < len;++i) {
    gdjs.tela_95inicioCode.GDNewText2Objects1[i].setColor("100;59;24");
}
}
}

}


};

gdjs.tela_95inicioCode.func = function(runtimeScene) {
runtimeScene.getOnceTriggers().startNewFrame();

gdjs.tela_95inicioCode.GDNewPanelSpriteObjects1.length = 0;
gdjs.tela_95inicioCode.GDNewPanelSpriteObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewTextObjects1.length = 0;
gdjs.tela_95inicioCode.GDNewTextObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewSpriteObjects1.length = 0;
gdjs.tela_95inicioCode.GDNewSpriteObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewText2Objects1.length = 0;
gdjs.tela_95inicioCode.GDNewText2Objects2.length = 0;
gdjs.tela_95inicioCode.GDGladiadorObjects1.length = 0;
gdjs.tela_95inicioCode.GDGladiadorObjects2.length = 0;
gdjs.tela_95inicioCode.GDpilarObjects1.length = 0;
gdjs.tela_95inicioCode.GDpilarObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewTiledSpriteObjects1.length = 0;
gdjs.tela_95inicioCode.GDNewTiledSpriteObjects2.length = 0;
gdjs.tela_95inicioCode.GDcolunaObjects1.length = 0;
gdjs.tela_95inicioCode.GDcolunaObjects2.length = 0;
gdjs.tela_95inicioCode.GDcoracaoObjects1.length = 0;
gdjs.tela_95inicioCode.GDcoracaoObjects2.length = 0;
gdjs.tela_95inicioCode.GDcabeca_9595guerreiroObjects1.length = 0;
gdjs.tela_95inicioCode.GDcabeca_9595guerreiroObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewSprite7Objects1.length = 0;
gdjs.tela_95inicioCode.GDNewSprite7Objects2.length = 0;
gdjs.tela_95inicioCode.GDIron_9595HelmetObjects1.length = 0;
gdjs.tela_95inicioCode.GDIron_9595HelmetObjects2.length = 0;
gdjs.tela_95inicioCode.GDApple2Objects1.length = 0;
gdjs.tela_95inicioCode.GDApple2Objects2.length = 0;
gdjs.tela_95inicioCode.GDtxt_9595macaObjects1.length = 0;
gdjs.tela_95inicioCode.GDtxt_9595macaObjects2.length = 0;
gdjs.tela_95inicioCode.GDslotObjects1.length = 0;
gdjs.tela_95inicioCode.GDslotObjects2.length = 0;
gdjs.tela_95inicioCode.GDAppleObjects1.length = 0;
gdjs.tela_95inicioCode.GDAppleObjects2.length = 0;
gdjs.tela_95inicioCode.GDinventario_9595txtObjects1.length = 0;
gdjs.tela_95inicioCode.GDinventario_9595txtObjects2.length = 0;
gdjs.tela_95inicioCode.GDtabObjects1.length = 0;
gdjs.tela_95inicioCode.GDtabObjects2.length = 0;

gdjs.tela_95inicioCode.eventsList0(runtimeScene);
gdjs.tela_95inicioCode.GDNewPanelSpriteObjects1.length = 0;
gdjs.tela_95inicioCode.GDNewPanelSpriteObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewTextObjects1.length = 0;
gdjs.tela_95inicioCode.GDNewTextObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewSpriteObjects1.length = 0;
gdjs.tela_95inicioCode.GDNewSpriteObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewText2Objects1.length = 0;
gdjs.tela_95inicioCode.GDNewText2Objects2.length = 0;
gdjs.tela_95inicioCode.GDGladiadorObjects1.length = 0;
gdjs.tela_95inicioCode.GDGladiadorObjects2.length = 0;
gdjs.tela_95inicioCode.GDpilarObjects1.length = 0;
gdjs.tela_95inicioCode.GDpilarObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewTiledSpriteObjects1.length = 0;
gdjs.tela_95inicioCode.GDNewTiledSpriteObjects2.length = 0;
gdjs.tela_95inicioCode.GDcolunaObjects1.length = 0;
gdjs.tela_95inicioCode.GDcolunaObjects2.length = 0;
gdjs.tela_95inicioCode.GDcoracaoObjects1.length = 0;
gdjs.tela_95inicioCode.GDcoracaoObjects2.length = 0;
gdjs.tela_95inicioCode.GDcabeca_9595guerreiroObjects1.length = 0;
gdjs.tela_95inicioCode.GDcabeca_9595guerreiroObjects2.length = 0;
gdjs.tela_95inicioCode.GDNewSprite7Objects1.length = 0;
gdjs.tela_95inicioCode.GDNewSprite7Objects2.length = 0;
gdjs.tela_95inicioCode.GDIron_9595HelmetObjects1.length = 0;
gdjs.tela_95inicioCode.GDIron_9595HelmetObjects2.length = 0;
gdjs.tela_95inicioCode.GDApple2Objects1.length = 0;
gdjs.tela_95inicioCode.GDApple2Objects2.length = 0;
gdjs.tela_95inicioCode.GDtxt_9595macaObjects1.length = 0;
gdjs.tela_95inicioCode.GDtxt_9595macaObjects2.length = 0;
gdjs.tela_95inicioCode.GDslotObjects1.length = 0;
gdjs.tela_95inicioCode.GDslotObjects2.length = 0;
gdjs.tela_95inicioCode.GDAppleObjects1.length = 0;
gdjs.tela_95inicioCode.GDAppleObjects2.length = 0;
gdjs.tela_95inicioCode.GDinventario_9595txtObjects1.length = 0;
gdjs.tela_95inicioCode.GDinventario_9595txtObjects2.length = 0;
gdjs.tela_95inicioCode.GDtabObjects1.length = 0;
gdjs.tela_95inicioCode.GDtabObjects2.length = 0;


return;

}

gdjs['tela_95inicioCode'] = gdjs.tela_95inicioCode;
