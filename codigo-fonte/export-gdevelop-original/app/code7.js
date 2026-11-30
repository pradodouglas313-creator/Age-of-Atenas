gdjs.fimCode = {};
gdjs.fimCode.localVariables = [];
gdjs.fimCode.idToCallbackMap = new Map();


gdjs.fimCode.eventsList0 = function(runtimeScene) {

};

gdjs.fimCode.func = function(runtimeScene) {
runtimeScene.getOnceTriggers().startNewFrame();


gdjs.fimCode.eventsList0(runtimeScene);


return;

}

gdjs['fimCode'] = gdjs.fimCode;
