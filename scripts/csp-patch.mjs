/**
 * MediaPipe's Emscripten glue builds functions from strings (`new Function`),
 * which Manifest V3 forbids ('unsafe-eval' is not allowed for extensions).
 * These are closure-based equivalents, the same technique Emscripten itself
 * uses when compiled with -sDYNAMIC_EXECUTION=0.
 */
const NAMED = `function createNamedFunction(name,body){return function(){"use strict";return body.apply(this,arguments)}}`;

const INVOKER = `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){
var argCount=argTypes.length;
if(argCount<2){throwBindingError("argTypes array size mismatch! Must at least get return value and 'this' types!")}
var isClassMethodFunc=argTypes[1]!==null&&classType!==null;
var needsDestructorStack=false;
for(var i=1;i<argTypes.length;++i){if(argTypes[i]!==null&&argTypes[i].destructorFunction===undefined){needsDestructorStack=true;break}}
var returns=argTypes[0].name!=="void";
return function(){
if(arguments.length!==argCount-2){throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+(argCount-2)+" args!")}
var destructors=needsDestructorStack?[]:null;
var wired=[cppTargetFunc];
var thisWired;
if(isClassMethodFunc){thisWired=argTypes[1].toWireType(destructors,this);wired.push(thisWired)}
for(var i=0;i<argCount-2;++i){wired.push(argTypes[i+2].toWireType(destructors,arguments[i]))}
var rv=cppInvokerFunc.apply(null,wired);
if(needsDestructorStack){runDestructors(destructors)}
else{for(var j=isClassMethodFunc?1:2;j<argTypes.length;++j){var p=j===1?thisWired:wired[j-(isClassMethodFunc?0:1)];if(argTypes[j].destructorFunction!==null){argTypes[j].destructorFunction(p)}}}
if(returns){return argTypes[0].fromWireType(rv)}
}}`;

const CALLER = `function __emval_get_method_caller(argCount,argTypes){
var types=__emval_lookupTypes(argCount,argTypes);
var retType=types[0];
return __emval_addMethodCaller(function(handle,name,destructors,args){
var values=[];var offset=0;
for(var i=0;i<argCount-1;++i){values.push(types[i+1].readValueFromPointer(args+offset));offset+=types[i+1]["argPackAdvance"]}
var rv=handle[name].apply(handle,values);
for(var j=0;j<argCount-1;++j){if(types[j+1]["deleteObject"]){types[j+1].deleteObject(values[j])}}
if(!retType.isVoid){return retType.toWireType(destructors,rv)}
})}`;

/** Replace everything from `start` up to (not including) `end`. */
function swap(source, start, end, replacement) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`CSP patch: could not find ${start}`);
  return source.slice(0, a) + replacement + source.slice(b);
}

export function patchEmscripten(source) {
  let out = swap(source, 'function createNamedFunction(', 'var emval_free_list', NAMED);
  out = swap(out, 'function craftInvokerFunction(', 'function heap32VectorToArray', INVOKER);
  out = swap(out, 'function __emval_get_method_caller(', 'function __emval_incref', CALLER);
  if (out.includes('new Function') || out.includes('new_(Function')) {
    throw new Error('CSP patch: dynamic code generation is still present');
  }
  return out;
}
