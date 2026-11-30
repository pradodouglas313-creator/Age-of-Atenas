gdjs.CasaCode = {};
gdjs.CasaCode.localVariables = [];
gdjs.CasaCode.idToCallbackMap = new Map();
gdjs.CasaCode.GDNewPanelSprite2Objects1= [];
gdjs.CasaCode.GDNewPanelSprite2Objects2= [];
gdjs.CasaCode.GDNewSpriteObjects1= [];
gdjs.CasaCode.GDNewSpriteObjects2= [];
gdjs.CasaCode.GDNewPanelSprite3Objects1= [];
gdjs.CasaCode.GDNewPanelSprite3Objects2= [];
gdjs.CasaCode.GDsaidaObjects1= [];
gdjs.CasaCode.GDsaidaObjects2= [];
gdjs.CasaCode.GDNewTextObjects1= [];
gdjs.CasaCode.GDNewTextObjects2= [];
gdjs.CasaCode.GDEntrarObjects1= [];
gdjs.CasaCode.GDEntrarObjects2= [];
gdjs.CasaCode.GDdescidaObjects1= [];
gdjs.CasaCode.GDdescidaObjects2= [];
gdjs.CasaCode.GDGladiadorObjects1= [];
gdjs.CasaCode.GDGladiadorObjects2= [];
gdjs.CasaCode.GDpilarObjects1= [];
gdjs.CasaCode.GDpilarObjects2= [];
gdjs.CasaCode.GDNewTiledSpriteObjects1= [];
gdjs.CasaCode.GDNewTiledSpriteObjects2= [];
gdjs.CasaCode.GDcolunaObjects1= [];
gdjs.CasaCode.GDcolunaObjects2= [];
gdjs.CasaCode.GDcoracaoObjects1= [];
gdjs.CasaCode.GDcoracaoObjects2= [];
gdjs.CasaCode.GDcabeca_9595guerreiroObjects1= [];
gdjs.CasaCode.GDcabeca_9595guerreiroObjects2= [];
gdjs.CasaCode.GDNewSprite7Objects1= [];
gdjs.CasaCode.GDNewSprite7Objects2= [];
gdjs.CasaCode.GDIron_9595HelmetObjects1= [];
gdjs.CasaCode.GDIron_9595HelmetObjects2= [];
gdjs.CasaCode.GDApple2Objects1= [];
gdjs.CasaCode.GDApple2Objects2= [];
gdjs.CasaCode.GDtxt_9595macaObjects1= [];
gdjs.CasaCode.GDtxt_9595macaObjects2= [];
gdjs.CasaCode.GDslotObjects1= [];
gdjs.CasaCode.GDslotObjects2= [];
gdjs.CasaCode.GDAppleObjects1= [];
gdjs.CasaCode.GDAppleObjects2= [];
gdjs.CasaCode.GDinventario_9595txtObjects1= [];
gdjs.CasaCode.GDinventario_9595txtObjects2= [];
gdjs.CasaCode.GDtabObjects1= [];
gdjs.CasaCode.GDtabObjects2= [];


gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects = Hashtable.newFrom({"Gladiador": gdjs.CasaCode.GDGladiadorObjects1});
gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDsaidaObjects1Objects = Hashtable.newFrom({"saida": gdjs.CasaCode.GDsaidaObjects1});
gdjs.CasaCode.eventsList0 = function(runtimeScene) {

{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.wasKeyReleased(runtimeScene, "e");
if (isConditionTrue_0) {
{gdjs.evtTools.runtimeScene.popScene(runtimeScene);
}
}

}


};gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects = Hashtable.newFrom({"Gladiador": gdjs.CasaCode.GDGladiadorObjects1});
gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDsaidaObjects1Objects = Hashtable.newFrom({"saida": gdjs.CasaCode.GDsaidaObjects1});
gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects = Hashtable.newFrom({"Gladiador": gdjs.CasaCode.GDGladiadorObjects1});
gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDEntrarObjects1Objects = Hashtable.newFrom({"Entrar": gdjs.CasaCode.GDEntrarObjects1});
gdjs.CasaCode.eventsList1 = function(runtimeScene) {

{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.wasKeyReleased(runtimeScene, "e");
if (isConditionTrue_0) {
{gdjs.evtTools.runtimeScene.pushScene(runtimeScene, "Porão");
}
}

}


};gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects = Hashtable.newFrom({"Gladiador": gdjs.CasaCode.GDGladiadorObjects1});
gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDEntrarObjects1Objects = Hashtable.newFrom({"Entrar": gdjs.CasaCode.GDEntrarObjects1});
gdjs.CasaCode.eventsList2 = function(runtimeScene) {

};gdjs.CasaCode.eventsList3 = function(runtimeScene) {

};gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects = Hashtable.newFrom({"Gladiador": gdjs.CasaCode.GDGladiadorObjects1});
gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDAppleObjects1Objects = Hashtable.newFrom({"Apple": gdjs.CasaCode.GDAppleObjects1});
gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDApple2Objects1Objects = Hashtable.newFrom({"Apple2": gdjs.CasaCode.GDApple2Objects1});
gdjs.CasaCode.eventsList4 = function(runtimeScene) {

{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.wasKeyJustPressed(runtimeScene, "f");
if (isConditionTrue_0) {
/* Reuse gdjs.CasaCode.GDApple2Objects1 */
/* Reuse gdjs.CasaCode.GDGladiadorObjects1 */
gdjs.copyArray(runtimeScene.getObjects("txt_maca"), gdjs.CasaCode.GDtxt_9595macaObjects1);
{for(var i = 0, len = gdjs.CasaCode.GDtxt_9595macaObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDtxt_9595macaObjects1[i].deleteFromScene(runtimeScene);
}
}
{for(var i = 0, len = gdjs.CasaCode.GDApple2Objects1.length ;i < len;++i) {
    gdjs.CasaCode.GDApple2Objects1[i].deleteFromScene(runtimeScene);
}
}
{for(var i = 0, len = gdjs.CasaCode.GDGladiadorObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDGladiadorObjects1[i].returnVariable(gdjs.CasaCode.GDGladiadorObjects1[i].getVariables().getFromIndex(1)).setNumber(0);
}
}
}

}


};gdjs.CasaCode.eventsList5 = function(runtimeScene) {

{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "Tab");
if (isConditionTrue_0) {

{ //Subevents
gdjs.CasaCode.eventsList4(runtimeScene);} //End of subevents
}

}


};gdjs.CasaCode.eventsList6 = function(runtimeScene) {

};gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDIron_95959595HelmetObjects1Objects = Hashtable.newFrom({"Iron_Helmet": gdjs.CasaCode.GDIron_9595HelmetObjects1});
gdjs.CasaCode.eventsList7 = function(runtimeScene) {

{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.runtimeScene.sceneJustBegins(runtimeScene);
if (isConditionTrue_0) {
gdjs.copyArray(runtimeScene.getObjects("Entrar"), gdjs.CasaCode.GDEntrarObjects1);
gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);
gdjs.copyArray(runtimeScene.getObjects("NewSprite"), gdjs.CasaCode.GDNewSpriteObjects1);
gdjs.copyArray(runtimeScene.getObjects("saida"), gdjs.CasaCode.GDsaidaObjects1);
{for(var i = 0, len = gdjs.CasaCode.GDNewSpriteObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDNewSpriteObjects1[i].hide();
}
}
{for(var i = 0, len = gdjs.CasaCode.GDsaidaObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDsaidaObjects1[i].hide();
}
}
{for(var i = 0, len = gdjs.CasaCode.GDEntrarObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDEntrarObjects1[i].hide();
}
}
{for(var i = 0, len = gdjs.CasaCode.GDGladiadorObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDGladiadorObjects1[i].getBehavior("PlatformerObject").setMaxSpeed(600);
}
}
{for(var i = 0, len = gdjs.CasaCode.GDGladiadorObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDGladiadorObjects1[i].getBehavior("PlatformerObject").setJumpSpeed(0);
}
}
}

}


{

gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
for (var i = 0, k = 0, l = gdjs.CasaCode.GDGladiadorObjects1.length;i<l;++i) {
    if ( gdjs.CasaCode.GDGladiadorObjects1[i].getBehavior("PlatformerObject").isMovingEvenALittle() ) {
        isConditionTrue_0 = true;
        gdjs.CasaCode.GDGladiadorObjects1[k] = gdjs.CasaCode.GDGladiadorObjects1[i];
        ++k;
    }
}
gdjs.CasaCode.GDGladiadorObjects1.length = k;
if (isConditionTrue_0) {
/* Reuse gdjs.CasaCode.GDGladiadorObjects1 */
{for(var i = 0, len = gdjs.CasaCode.GDGladiadorObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDGladiadorObjects1[i].getBehavior("Animation").setAnimationName("andar");
}
}
}

}


{

gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
for (var i = 0, k = 0, l = gdjs.CasaCode.GDGladiadorObjects1.length;i<l;++i) {
    if ( !(gdjs.CasaCode.GDGladiadorObjects1[i].getBehavior("PlatformerObject").isMovingEvenALittle()) ) {
        isConditionTrue_0 = true;
        gdjs.CasaCode.GDGladiadorObjects1[k] = gdjs.CasaCode.GDGladiadorObjects1[i];
        ++k;
    }
}
gdjs.CasaCode.GDGladiadorObjects1.length = k;
if (isConditionTrue_0) {
/* Reuse gdjs.CasaCode.GDGladiadorObjects1 */
{for(var i = 0, len = gdjs.CasaCode.GDGladiadorObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDGladiadorObjects1[i].getBehavior("Animation").setAnimationName("parado");
}
}
}

}


{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "Left");
if (isConditionTrue_0) {
gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);
{for(var i = 0, len = gdjs.CasaCode.GDGladiadorObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDGladiadorObjects1[i].getBehavior("Flippable").flipX(true);
}
}
}

}


{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "Right");
if (isConditionTrue_0) {
gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);
{for(var i = 0, len = gdjs.CasaCode.GDGladiadorObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDGladiadorObjects1[i].getBehavior("Flippable").flipX(false);
}
}
}

}


{

gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);
gdjs.copyArray(runtimeScene.getObjects("saida"), gdjs.CasaCode.GDsaidaObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.object.hitBoxesCollisionTest(gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects, gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDsaidaObjects1Objects, false, runtimeScene, false);
if (isConditionTrue_0) {
gdjs.copyArray(runtimeScene.getObjects("NewText"), gdjs.CasaCode.GDNewTextObjects1);
{for(var i = 0, len = gdjs.CasaCode.GDNewTextObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDNewTextObjects1[i].hide(false);
}
}

{ //Subevents
gdjs.CasaCode.eventsList0(runtimeScene);} //End of subevents
}

}


{

gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);
gdjs.copyArray(runtimeScene.getObjects("saida"), gdjs.CasaCode.GDsaidaObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.object.hitBoxesCollisionTest(gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects, gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDsaidaObjects1Objects, true, runtimeScene, false);
if (isConditionTrue_0) {
gdjs.copyArray(runtimeScene.getObjects("NewText"), gdjs.CasaCode.GDNewTextObjects1);
{for(var i = 0, len = gdjs.CasaCode.GDNewTextObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDNewTextObjects1[i].hide();
}
}
}

}


{

gdjs.copyArray(runtimeScene.getObjects("Entrar"), gdjs.CasaCode.GDEntrarObjects1);
gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.object.hitBoxesCollisionTest(gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects, gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDEntrarObjects1Objects, false, runtimeScene, false);
if (isConditionTrue_0) {
gdjs.copyArray(runtimeScene.getObjects("descida"), gdjs.CasaCode.GDdescidaObjects1);
{for(var i = 0, len = gdjs.CasaCode.GDdescidaObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDdescidaObjects1[i].hide(false);
}
}

{ //Subevents
gdjs.CasaCode.eventsList1(runtimeScene);} //End of subevents
}

}


{

gdjs.copyArray(runtimeScene.getObjects("Entrar"), gdjs.CasaCode.GDEntrarObjects1);
gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.object.hitBoxesCollisionTest(gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects, gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDEntrarObjects1Objects, true, runtimeScene, false);
if (isConditionTrue_0) {
gdjs.copyArray(runtimeScene.getObjects("descida"), gdjs.CasaCode.GDdescidaObjects1);
{for(var i = 0, len = gdjs.CasaCode.GDdescidaObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDdescidaObjects1[i].hide();
}
}
}

}


{


gdjs.CasaCode.eventsList2(runtimeScene);
}


{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.runtimeScene.sceneJustBegins(runtimeScene);
if (isConditionTrue_0) {
{gdjs.evtTools.camera.hideLayer(runtimeScene, "inventario");
}
}

}


{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.input.isKeyPressed(runtimeScene, "Tab");
if (isConditionTrue_0) {
{gdjs.evtTools.camera.showLayer(runtimeScene, "inventario");
}
}

}


{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = !(gdjs.evtTools.input.isKeyPressed(runtimeScene, "Tab"));
if (isConditionTrue_0) {
{gdjs.evtTools.camera.hideLayer(runtimeScene, "inventario");
}
}

}


{


gdjs.CasaCode.eventsList3(runtimeScene);
}


{

gdjs.copyArray(runtimeScene.getObjects("Apple"), gdjs.CasaCode.GDAppleObjects1);
gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
isConditionTrue_0 = gdjs.evtTools.object.hitBoxesCollisionTest(gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDGladiadorObjects1Objects, gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDAppleObjects1Objects, false, runtimeScene, false);
if (isConditionTrue_0) {
/* Reuse gdjs.CasaCode.GDAppleObjects1 */
/* Reuse gdjs.CasaCode.GDGladiadorObjects1 */
{for(var i = 0, len = gdjs.CasaCode.GDAppleObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDAppleObjects1[i].deleteFromScene(runtimeScene);
}
}
{for(var i = 0, len = gdjs.CasaCode.GDGladiadorObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDGladiadorObjects1[i].returnVariable(gdjs.CasaCode.GDGladiadorObjects1[i].getVariables().getFromIndex(1)).setNumber(1);
}
}
}

}


{

gdjs.copyArray(runtimeScene.getObjects("Gladiador"), gdjs.CasaCode.GDGladiadorObjects1);

let isConditionTrue_0 = false;
isConditionTrue_0 = false;
for (var i = 0, k = 0, l = gdjs.CasaCode.GDGladiadorObjects1.length;i<l;++i) {
    if ( gdjs.CasaCode.GDGladiadorObjects1[i].getVariableNumber(gdjs.CasaCode.GDGladiadorObjects1[i].getVariables().getFromIndex(1)) > 0 ) {
        isConditionTrue_0 = true;
        gdjs.CasaCode.GDGladiadorObjects1[k] = gdjs.CasaCode.GDGladiadorObjects1[i];
        ++k;
    }
}
gdjs.CasaCode.GDGladiadorObjects1.length = k;
if (isConditionTrue_0) {
isConditionTrue_0 = false;
{isConditionTrue_0 = runtimeScene.getOnceTriggers().triggerOnce(15234020);
}
}
if (isConditionTrue_0) {
gdjs.copyArray(runtimeScene.getObjects("slot"), gdjs.CasaCode.GDslotObjects1);
gdjs.CasaCode.GDApple2Objects1.length = 0;

{gdjs.evtTools.object.createObjectOnScene(runtimeScene, gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDApple2Objects1Objects, (( gdjs.CasaCode.GDslotObjects1.length === 0 ) ? 0 :gdjs.CasaCode.GDslotObjects1[0].getPointX("slot1")), (( gdjs.CasaCode.GDslotObjects1.length === 0 ) ? 0 :gdjs.CasaCode.GDslotObjects1[0].getPointY("slot1")), "inventario");
}
{for(var i = 0, len = gdjs.CasaCode.GDApple2Objects1.length ;i < len;++i) {
    gdjs.CasaCode.GDApple2Objects1[i].getBehavior("Scale").setScale(5);
}
}

{ //Subevents
gdjs.CasaCode.eventsList5(runtimeScene);} //End of subevents
}

}


{


gdjs.CasaCode.eventsList6(runtimeScene);
}


{


let isConditionTrue_0 = false;
isConditionTrue_0 = false;
{isConditionTrue_0 = runtimeScene.getGame().getVariables().getFromIndex(0).getAsBoolean();
}
if (isConditionTrue_0) {
gdjs.copyArray(runtimeScene.getObjects("slot"), gdjs.CasaCode.GDslotObjects1);
gdjs.CasaCode.GDIron_9595HelmetObjects1.length = 0;

{gdjs.evtTools.object.createObjectOnScene(runtimeScene, gdjs.CasaCode.mapOfGDgdjs_9546CasaCode_9546GDIron_95959595HelmetObjects1Objects, (( gdjs.CasaCode.GDslotObjects1.length === 0 ) ? 0 :gdjs.CasaCode.GDslotObjects1[0].getPointX("slot2")), (( gdjs.CasaCode.GDslotObjects1.length === 0 ) ? 0 :gdjs.CasaCode.GDslotObjects1[0].getPointY("slot2")), "inventario");
}
{for(var i = 0, len = gdjs.CasaCode.GDIron_9595HelmetObjects1.length ;i < len;++i) {
    gdjs.CasaCode.GDIron_9595HelmetObjects1[i].getBehavior("Scale").setScale(6);
}
}
}

}


};

gdjs.CasaCode.func = function(runtimeScene) {
runtimeScene.getOnceTriggers().startNewFrame();

gdjs.CasaCode.GDNewPanelSprite2Objects1.length = 0;
gdjs.CasaCode.GDNewPanelSprite2Objects2.length = 0;
gdjs.CasaCode.GDNewSpriteObjects1.length = 0;
gdjs.CasaCode.GDNewSpriteObjects2.length = 0;
gdjs.CasaCode.GDNewPanelSprite3Objects1.length = 0;
gdjs.CasaCode.GDNewPanelSprite3Objects2.length = 0;
gdjs.CasaCode.GDsaidaObjects1.length = 0;
gdjs.CasaCode.GDsaidaObjects2.length = 0;
gdjs.CasaCode.GDNewTextObjects1.length = 0;
gdjs.CasaCode.GDNewTextObjects2.length = 0;
gdjs.CasaCode.GDEntrarObjects1.length = 0;
gdjs.CasaCode.GDEntrarObjects2.length = 0;
gdjs.CasaCode.GDdescidaObjects1.length = 0;
gdjs.CasaCode.GDdescidaObjects2.length = 0;
gdjs.CasaCode.GDGladiadorObjects1.length = 0;
gdjs.CasaCode.GDGladiadorObjects2.length = 0;
gdjs.CasaCode.GDpilarObjects1.length = 0;
gdjs.CasaCode.GDpilarObjects2.length = 0;
gdjs.CasaCode.GDNewTiledSpriteObjects1.length = 0;
gdjs.CasaCode.GDNewTiledSpriteObjects2.length = 0;
gdjs.CasaCode.GDcolunaObjects1.length = 0;
gdjs.CasaCode.GDcolunaObjects2.length = 0;
gdjs.CasaCode.GDcoracaoObjects1.length = 0;
gdjs.CasaCode.GDcoracaoObjects2.length = 0;
gdjs.CasaCode.GDcabeca_9595guerreiroObjects1.length = 0;
gdjs.CasaCode.GDcabeca_9595guerreiroObjects2.length = 0;
gdjs.CasaCode.GDNewSprite7Objects1.length = 0;
gdjs.CasaCode.GDNewSprite7Objects2.length = 0;
gdjs.CasaCode.GDIron_9595HelmetObjects1.length = 0;
gdjs.CasaCode.GDIron_9595HelmetObjects2.length = 0;
gdjs.CasaCode.GDApple2Objects1.length = 0;
gdjs.CasaCode.GDApple2Objects2.length = 0;
gdjs.CasaCode.GDtxt_9595macaObjects1.length = 0;
gdjs.CasaCode.GDtxt_9595macaObjects2.length = 0;
gdjs.CasaCode.GDslotObjects1.length = 0;
gdjs.CasaCode.GDslotObjects2.length = 0;
gdjs.CasaCode.GDAppleObjects1.length = 0;
gdjs.CasaCode.GDAppleObjects2.length = 0;
gdjs.CasaCode.GDinventario_9595txtObjects1.length = 0;
gdjs.CasaCode.GDinventario_9595txtObjects2.length = 0;
gdjs.CasaCode.GDtabObjects1.length = 0;
gdjs.CasaCode.GDtabObjects2.length = 0;

gdjs.CasaCode.eventsList7(runtimeScene);
gdjs.CasaCode.GDNewPanelSprite2Objects1.length = 0;
gdjs.CasaCode.GDNewPanelSprite2Objects2.length = 0;
gdjs.CasaCode.GDNewSpriteObjects1.length = 0;
gdjs.CasaCode.GDNewSpriteObjects2.length = 0;
gdjs.CasaCode.GDNewPanelSprite3Objects1.length = 0;
gdjs.CasaCode.GDNewPanelSprite3Objects2.length = 0;
gdjs.CasaCode.GDsaidaObjects1.length = 0;
gdjs.CasaCode.GDsaidaObjects2.length = 0;
gdjs.CasaCode.GDNewTextObjects1.length = 0;
gdjs.CasaCode.GDNewTextObjects2.length = 0;
gdjs.CasaCode.GDEntrarObjects1.length = 0;
gdjs.CasaCode.GDEntrarObjects2.length = 0;
gdjs.CasaCode.GDdescidaObjects1.length = 0;
gdjs.CasaCode.GDdescidaObjects2.length = 0;
gdjs.CasaCode.GDGladiadorObjects1.length = 0;
gdjs.CasaCode.GDGladiadorObjects2.length = 0;
gdjs.CasaCode.GDpilarObjects1.length = 0;
gdjs.CasaCode.GDpilarObjects2.length = 0;
gdjs.CasaCode.GDNewTiledSpriteObjects1.length = 0;
gdjs.CasaCode.GDNewTiledSpriteObjects2.length = 0;
gdjs.CasaCode.GDcolunaObjects1.length = 0;
gdjs.CasaCode.GDcolunaObjects2.length = 0;
gdjs.CasaCode.GDcoracaoObjects1.length = 0;
gdjs.CasaCode.GDcoracaoObjects2.length = 0;
gdjs.CasaCode.GDcabeca_9595guerreiroObjects1.length = 0;
gdjs.CasaCode.GDcabeca_9595guerreiroObjects2.length = 0;
gdjs.CasaCode.GDNewSprite7Objects1.length = 0;
gdjs.CasaCode.GDNewSprite7Objects2.length = 0;
gdjs.CasaCode.GDIron_9595HelmetObjects1.length = 0;
gdjs.CasaCode.GDIron_9595HelmetObjects2.length = 0;
gdjs.CasaCode.GDApple2Objects1.length = 0;
gdjs.CasaCode.GDApple2Objects2.length = 0;
gdjs.CasaCode.GDtxt_9595macaObjects1.length = 0;
gdjs.CasaCode.GDtxt_9595macaObjects2.length = 0;
gdjs.CasaCode.GDslotObjects1.length = 0;
gdjs.CasaCode.GDslotObjects2.length = 0;
gdjs.CasaCode.GDAppleObjects1.length = 0;
gdjs.CasaCode.GDAppleObjects2.length = 0;
gdjs.CasaCode.GDinventario_9595txtObjects1.length = 0;
gdjs.CasaCode.GDinventario_9595txtObjects2.length = 0;
gdjs.CasaCode.GDtabObjects1.length = 0;
gdjs.CasaCode.GDtabObjects2.length = 0;


return;

}

gdjs['CasaCode'] = gdjs.CasaCode;
