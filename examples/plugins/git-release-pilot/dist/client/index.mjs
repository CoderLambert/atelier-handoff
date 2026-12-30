// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.
var GLOBAL_PROJECT_KEY="__global__";function toProjectKey(projectId){return typeof projectId=="string"&&projectId.trim().length>0?projectId.trim():GLOBAL_PROJECT_KEY}function parseOpenDiffArgs(args){if(typeof args=="string")return{path:args.trim(),projectId:null};if(args&&typeof args=="object"){let obj=args,path=typeof obj.path=="string"?obj.path.trim():"",projectId=typeof obj.projectId=="string"&&obj.projectId.trim().length>0?obj.projectId.trim():null;return{path,projectId}}return{path:"",projectId:null}}function createPendingDiffStore(){let seq=0,latestByProject=new Map,listeners=new Set;return{publish(path,projectId){seq+=1;let normalizedProject=typeof projectId=="string"&&projectId.trim().length>0?projectId.trim():null,req={path:path.trim(),projectId:normalizedProject,seq};latestByProject.set(toProjectKey(normalizedProject),req);for(let listener of listeners)listener(req);return req},getLatest(projectId){let scoped=latestByProject.get(toProjectKey(projectId));return scoped||(projectId?latestByProject.get(GLOBAL_PROJECT_KEY)??null:null)},consume(projectId){let key=toProjectKey(projectId),scoped=latestByProject.get(key);if(scoped)return latestByProject.delete(key),scoped;if(projectId){let globalReq=latestByProject.get(GLOBAL_PROJECT_KEY);if(globalReq)return latestByProject.delete(GLOBAL_PROJECT_KEY),globalReq}return null},subscribe(listener){return listeners.add(listener),()=>{listeners.delete(listener)}},clear(){latestByProject.clear(),listeners.clear()}}}var PLUGIN_ID="community.git-release-pilot",STYLE_SELECTOR=`style[data-atelier-plugin="${PLUGIN_ID}"]`,COMMIT_TYPES=[{key:"feat",label:"feat",desc:"New feature"},{key:"fix",label:"fix",desc:"Bug fix"},{key:"refactor",label:"refactor",desc:"Code refactoring"},{key:"docs",label:"docs",desc:"Documentation"},{key:"chore",label:"chore",desc:"Maintenance / chores"}],COMMIT_LIMIT_OPTIONS=[10,20,30];function getErrorMessage(err){return err instanceof Error&&err.message?err.message:typeof err=="object"&&err!==null&&"message"in err?String(err.message??err):String(err)}function gitStatusBadge(file){let idx=String(file.indexStatus??"").trim(),wt=String(file.workingTreeStatus??"").trim();return idx==="?"||wt==="?"?{code:"U",label:"Untracked",toneClass:"grp-pill-success"}:idx==="D"||wt==="D"?{code:"D",label:"Deleted",toneClass:"grp-pill-destructive"}:idx==="A"||wt==="A"?{code:"A",label:"Added",toneClass:"grp-pill-success"}:idx==="R"||wt==="R"?{code:"R",label:"Renamed",toneClass:"grp-pill-info"}:{code:"M",label:"Modified",toneClass:"grp-pill-warning"}}function copyText(text){return typeof navigator<"u"&&navigator.clipboard?.writeText?navigator.clipboard.writeText(text):Promise.reject(new Error("Clipboard unavailable"))}import{useCallback,useEffect,useMemo as useMemo2,useRef,useState}from"react";import{forwardRef as forwardRef2,createElement as createElement3}from"react";var toKebabCase=string=>string?.replace(/([a-z0-9])([A-Z])/g,"$1-$2").toLowerCase();function toLucideIconData(iconName,iconNode,aliases=[]){if(iconNode==null)throw new Error("[lucide]: iconNode is required when icon name is used");return{name:toKebabCase(iconName),size:24,node:iconNode,...aliases.length>0?{aliases}:{}}}var toCamelCase=string=>{let out="",upperNext=!1;for(let ch of string){if(ch==="-"||ch==="_"||ch<=" "){upperNext=out.length>0;continue}out.length===0?out+=ch.toLowerCase():out+=upperNext?ch.toUpperCase():ch,upperNext=!1}return out};var toPascalCase=string=>{let camelCase=toCamelCase(string);return camelCase.charAt(0).toUpperCase()+camelCase.slice(1)};import{forwardRef,createElement as createElement2}from"react";var mergeClasses=(...classes)=>{let tokens=new Set;for(let cls of classes)if(typeof cls=="string")for(let token of cls.split(/\s+/))token&&tokens.add(token);return[...tokens].join(" ")};var defaultAttributes={xmlns:"http://www.w3.org/2000/svg",width:24,height:24,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"};function isDefined(value){return value!=null}function buildLucideIconNode(icon,params={}){let attributeNames=params.attributeNames??{},getAttributeName=attributeName=>attributeNames[attributeName]??attributeName,viewBoxWidth=icon.size??icon.width??defaultAttributes.width,viewBoxHeight=icon.size??icon.height??defaultAttributes.height,aliasClassNames=icon.aliases?.filter(alias=>typeof alias=="string"&&alias.trim()!=="").map(alias=>`lucide-${alias}`)??[],iconClassNames=[...icon.name?[`lucide-${icon.name}`]:[],...aliasClassNames],classNamesFromClassName=params.className?.split(" ").filter(Boolean)??[],className=params.includeDefaultClasses===!1?mergeClasses(...classNamesFromClassName):mergeClasses("lucide",...iconClassNames,...classNamesFromClassName),calculatedStrokeWidth=params.absoluteStrokeWidth?Number(params.strokeWidth??defaultAttributes["stroke-width"])*Number(icon.size??icon.width??defaultAttributes.width)/Number(params.size??params.width??defaultAttributes.width):params.strokeWidth??defaultAttributes["stroke-width"];return["svg",{...Object.entries(defaultAttributes).reduce((attrs,[attrName,value])=>(attrs[getAttributeName(attrName)]=value,attrs),{}),..."color"in params&&params.color&&{[getAttributeName("stroke")]:params.color},..."size"in params&&isDefined(params.size)&&{[getAttributeName("width")]:params.size,[getAttributeName("height")]:params.size},..."width"in params&&isDefined(params.width)&&{[getAttributeName("width")]:params.width},..."height"in params&&isDefined(params.height)&&{[getAttributeName("height")]:params.height},[getAttributeName("stroke-width")]:calculatedStrokeWidth,...className&&{[getAttributeName("class")]:className},[getAttributeName("viewBox")]:`0 0 ${viewBoxWidth} ${viewBoxHeight}`,...params.hasA11yProp===!1?{[getAttributeName("aria-hidden")]:"true"}:{},..."attributes"in params&&params.attributes},icon.node.map(child=>{let[name,attrs,children]=child,nextAttrs=params.nonScalingStroke?{[getAttributeName("vector-effect")]:"non-scaling-stroke",...attrs}:attrs;return children?[name,nextAttrs,children]:[name,nextAttrs]})]}function buildLucideIconForReact(icon,params={}){return buildLucideIconNode(icon,{...params,attributeNames:{...params.attributeNames,class:"className","stroke-width":"strokeWidth","stroke-linecap":"strokeLinecap","stroke-linejoin":"strokeLinejoin","vector-effect":"vectorEffect"}})}var hasA11yProp=props=>{if(props==null||typeof props!="object")return!1;for(let prop in props)if(Object.prototype.hasOwnProperty.call(props,prop)&&(prop.startsWith("aria-")||prop==="role"||prop==="title")&&props[prop]!=null)return!0;return!1};import{createContext,useContext,useMemo,createElement}from"react";var LucideContext=createContext({});var useLucideContext=()=>useContext(LucideContext);var Icon=forwardRef(({color,size,width,height,strokeWidth,absoluteStrokeWidth,nonScalingStroke,className="",children,iconNode=[],icon={node:iconNode,aliases:[],size:24},...rest},ref)=>{let{size:contextSize=24,strokeWidth:contextStrokeWidth=2,absoluteStrokeWidth:contextAbsoluteStrokeWidth=!1,nonScalingStroke:contextNonScalingStroke=!1,color:contextColor="currentColor",className:contextClass=""}=useLucideContext()??{},hasAccessibleProp=!!children||hasA11yProp(rest),[name,svgAttributes,builtIconNode=[]]=buildLucideIconForReact(icon,{color:color??contextColor,width:width??size??contextSize,height:height??size??contextSize,strokeWidth:strokeWidth??contextStrokeWidth,absoluteStrokeWidth:absoluteStrokeWidth??contextAbsoluteStrokeWidth,nonScalingStroke:nonScalingStroke??contextNonScalingStroke,className:mergeClasses(contextClass,className),hasA11yProp:hasAccessibleProp,attributes:rest});return createElement2(name,{ref,...svgAttributes},[...builtIconNode.map(([tag,attrs])=>createElement2(tag,attrs)),...Array.isArray(children)?children:[children]])});function createLucideIcon(iconDataOrName,iconNode=[],aliases=[]){let iconData=typeof iconDataOrName=="string"?toLucideIconData(iconDataOrName,iconNode,aliases):iconDataOrName,Component=forwardRef2(({className,...props},ref)=>createElement3(Icon,{ref,icon:iconData,className,...props}));return iconData.name&&(Component.displayName=toPascalCase(iconData.name)),Component}var __iconData={name:"check",size:24,node:[["path",{d:"M20 6 9 17l-5-5",key:"1gmf2c"}]]};__iconData.node;var Check=createLucideIcon(__iconData);var __iconData2={name:"circle-check",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"m16 9-5.5 5.5L8 12",key:"xofnsj"}]],aliases:["check-circle-2"]};__iconData2.node;var CircleCheck=createLucideIcon(__iconData2);var __iconData3={name:"copy",size:24,node:[["rect",{width:"14",height:"14",x:"8",y:"8",rx:"2",ry:"2",key:"17jyea"}],["path",{d:"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",key:"zix9uf"}]]};__iconData3.node;var Copy=createLucideIcon(__iconData3);var __iconData4={name:"external-link",size:24,node:[["path",{d:"M15 3h6v6",key:"1q9fwt"}],["path",{d:"M10 14 21 3",key:"gplh6r"}],["path",{d:"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",key:"a6xqqp"}]]};__iconData4.node;var ExternalLink=createLucideIcon(__iconData4);var __iconData5={name:"file-diff",size:24,node:[["path",{d:"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",key:"1oefj6"}],["path",{d:"M9 10h6",key:"9gxzsh"}],["path",{d:"M12 13V7",key:"h0r20n"}],["path",{d:"M9 17h6",key:"r8uit2"}]]};__iconData5.node;var FileDiff=createLucideIcon(__iconData5);var __iconData6={name:"file-text",size:24,node:[["path",{d:"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",key:"1oefj6"}],["path",{d:"M14 2v5a1 1 0 0 0 1 1h5",key:"wfsgrz"}],["path",{d:"M10 9H8",key:"b1mrlr"}],["path",{d:"M16 13H8",key:"t4e002"}],["path",{d:"M16 17H8",key:"z1uh3a"}]]};__iconData6.node;var FileText=createLucideIcon(__iconData6);var __iconData7={name:"git-branch",size:24,node:[["path",{d:"M15 6a9 9 0 0 0-9 9V3",key:"1cii5b"}],["circle",{cx:"18",cy:"6",r:"3",key:"1h7g24"}],["circle",{cx:"6",cy:"18",r:"3",key:"fqmcym"}]]};__iconData7.node;var GitBranch=createLucideIcon(__iconData7);var __iconData8={name:"git-commit-horizontal",size:24,node:[["circle",{cx:"12",cy:"12",r:"3",key:"1v7zrd"}],["line",{x1:"3",x2:"9",y1:"12",y2:"12",key:"1dyftd"}],["line",{x1:"15",x2:"21",y1:"12",y2:"12",key:"oup4p8"}]],aliases:["git-commit"]};__iconData8.node;var GitCommitHorizontal=createLucideIcon(__iconData8);var __iconData9={name:"refresh-cw",size:24,node:[["path",{d:"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",key:"v9h5vc"}],["path",{d:"M21 3v5h-5",key:"1q7to0"}],["path",{d:"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",key:"3uifl3"}],["path",{d:"M8 16H3v5",key:"1cv678"}]]};__iconData9.node;var RefreshCw=createLucideIcon(__iconData9);var __iconData10={name:"rocket",size:24,node:[["path",{d:"M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5",key:"qeys4"}],["path",{d:"M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09",key:"u4xsad"}],["path",{d:"M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z",key:"676m9"}],["path",{d:"M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05",key:"92ym6u"}]]};__iconData10.node;var Rocket=createLucideIcon(__iconData10);var __iconData11={name:"save",size:24,node:[["path",{d:"M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",key:"1c8476"}],["path",{d:"M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7",key:"1ydtos"}],["path",{d:"M7 3v4a1 1 0 0 0 1 1h7",key:"t51u73"}]]};__iconData11.node;var Save=createLucideIcon(__iconData11);var __iconData12={name:"tag",size:24,node:[["path",{d:"M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z",key:"vktsd0"}],["circle",{cx:"7.5",cy:"7.5",r:".5",fill:"currentColor",key:"kqv944"}]]};__iconData12.node;var Tag=createLucideIcon(__iconData12);var __iconData13={name:"triangle-exclamation-point",size:24,node:[["path",{d:"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",key:"wmoenq"}],["path",{d:"M12 9v4",key:"juzpu7"}],["path",{d:"M12 17h.01",key:"p32p05"}]],aliases:["alert-triangle","triangle-alert"]};__iconData13.node;var TriangleExclamationPoint=createLucideIcon(__iconData13);import{jsx}from"react/jsx-runtime";var registeredTooltip=null;function setPluginHostTooltip(sdk){registeredTooltip=sdk.ui.components.Tooltip}function clearPluginHostTooltip(){registeredTooltip=null}function HostTooltip(props){let Tooltip=registeredTooltip;return Tooltip?jsx(Tooltip,{...props}):props.children}import{jsx as jsx2,jsxs}from"react/jsx-runtime";function splitDisplayPath(filePath){let idx=filePath.lastIndexOf("/");return idx<0?{name:filePath,dir:""}:{name:filePath.slice(idx+1),dir:filePath.slice(0,idx)}}function GitSidebarSlot({pluginId,projectId,sdk,Button,Input,Checkbox,commitTypes,getStatusBadge,getErrorMessage:getErrorMessage2,onOpenDiff,onOpenStudio}){let[branch,setBranch]=useState("HEAD"),[files,setFiles]=useState([]),[selectedPaths,setSelectedPaths]=useState(()=>new Set),[loading,setLoading]=useState(!1),[error,setError]=useState(""),[commitType,setCommitType]=useState("feat"),[commitSubject,setCommitSubject]=useState(""),[committing,setCommitting]=useState(!1),overviewGenRef=useRef(0),projectGenRef=useRef(0),initializedSelectionRef=useRef(!1),loadOverview=useCallback(async()=>{let gen=++overviewGenRef.current;setLoading(!0),setError("");try{let res=await sdk.worker.call("git.overview",{limit:15});if(overviewGenRef.current!==gen)return;let nextFiles=Array.isArray(res?.files)?res.files:[];setBranch(res?.branch||"HEAD"),setFiles(nextFiles),setSelectedPaths(prev=>{let valid=new Set(nextFiles.map(f=>f.path));if(!initializedSelectionRef.current)return initializedSelectionRef.current=!0,valid;let next=new Set;for(let p of prev)valid.has(p)&&next.add(p);return next})}catch(err){if(overviewGenRef.current!==gen)return;setError(getErrorMessage2(err))}finally{overviewGenRef.current===gen&&setLoading(!1)}},[sdk,getErrorMessage2]);useEffect(()=>{projectGenRef.current+=1,overviewGenRef.current+=1,initializedSelectionRef.current=!1,setBranch("HEAD"),setFiles([]),setSelectedPaths(new Set),setError(""),setCommitSubject(""),setCommitting(!1),loadOverview();let alive=!0,unsubEvent=null;return sdk.worker.onEvent(evt=>{alive&&(evt?.event==="git.committed"||evt?.event==="changelog.written")&&loadOverview()}).then(fn=>{alive?unsubEvent=fn:fn?.()}).catch(()=>{}),()=>{alive=!1,projectGenRef.current+=1,overviewGenRef.current+=1,unsubEvent?.()}},[projectId,sdk,loadOverview]);let togglePath=filePath=>{initializedSelectionRef.current=!0,setSelectedPaths(prev=>{let next=new Set(prev);return next.has(filePath)?next.delete(filePath):next.add(filePath),next})},formattedMessage=useMemo2(()=>{let subject=commitSubject.trim();return subject?`${commitType}: ${subject}`:""},[commitType,commitSubject]),handleQuickCommit=async e=>{if(e.preventDefault(),!formattedMessage){sdk.ui.toast({message:"Enter a commit subject before committing.",tone:"warning",durationMs:2200});return}let projectGen=projectGenRef.current;setCommitting(!0),setError("");try{let paths=[...selectedPaths],res=await sdk.worker.call("git.stageAndCommit",{paths,message:formattedMessage});if(projectGenRef.current!==projectGen)return;let shortOid=String(res?.oid||"").slice(0,7);sdk.ui.toast({message:shortOid?`Committed ${shortOid}: ${formattedMessage}`:`Committed: ${formattedMessage}`,tone:"success",durationMs:2600}),setCommitSubject(""),initializedSelectionRef.current=!1,loadOverview()}catch(err){if(projectGenRef.current!==projectGen)return;let msg=getErrorMessage2(err);setError(msg),sdk.ui.toast({message:"Commit failed",detail:msg,tone:"error",durationMs:3200})}finally{projectGenRef.current===projectGen&&setCommitting(!1)}};return jsxs("div",{"data-plugin-id":pluginId,className:"grp-sidebar-root",children:[jsxs("div",{className:"grp-sidebar-header",children:[jsx2(HostTooltip,{content:`Branch: ${branch}`,children:jsxs("div",{className:"grp-sidebar-branch",children:[jsx2(GitBranch,{size:12,"aria-hidden":"true"}),jsx2("span",{className:"grp-sidebar-branch-name",children:branch}),jsx2("span",{className:"grp-pill grp-pill-warning",children:files.length})]})}),jsxs("div",{className:"grp-sidebar-actions",children:[jsx2(Button,{type:"button",variant:"ghost",size:"icon-xs",onClick:()=>{loadOverview()},title:"Refresh Git status","aria-label":"Refresh Git status",children:jsx2(RefreshCw,{size:12,className:loading?"grp-spin":void 0,"aria-hidden":"true"})}),jsx2(Button,{type:"button",variant:"ghost",size:"icon-xs",onClick:onOpenStudio,title:"Open Git Release Pilot Studio","aria-label":"Open Git Release Pilot Studio",children:jsx2(Rocket,{size:12,"aria-hidden":"true"})})]})]}),jsxs("div",{className:"grp-sidebar-subbar",children:[jsxs("span",{className:"grp-sidebar-count",children:[selectedPaths.size,"/",files.length," selected"]}),jsxs("div",{className:"grp-files-actions",children:[jsx2(Button,{type:"button",variant:"ghost",size:"xs",onClick:()=>{initializedSelectionRef.current=!0,setSelectedPaths(new Set(files.map(f=>f.path)))},disabled:files.length===0,children:"All"}),jsx2(Button,{type:"button",variant:"ghost",size:"xs",onClick:()=>{initializedSelectionRef.current=!0,setSelectedPaths(new Set)},disabled:selectedPaths.size===0,children:"None"})]})]}),error&&jsxs("div",{className:"grp-error grp-sidebar-error",role:"alert",children:[jsx2(TriangleExclamationPoint,{size:12,"aria-hidden":"true"}),jsx2("span",{children:error})]}),jsx2("div",{className:"grp-sidebar-list",children:files.length===0?jsxs("div",{className:"grp-empty-tree",children:[!loading&&jsx2(CircleCheck,{size:13,className:"grp-empty-icon","aria-hidden":"true"}),jsx2("span",{children:loading?"Loading Git status...":"Working tree clean."})]}):files.map(file=>{let badge=getStatusBadge(file),checked=selectedPaths.has(file.path),{name,dir}=splitDisplayPath(file.path);return jsxs("div",{className:"grp-row grp-sidebar-row",children:[jsx2(Checkbox,{className:"grp-checkbox",checked,onCheckedChange:()=>togglePath(file.path),"aria-label":`Select ${file.path} for commit`}),jsx2(HostTooltip,{content:`${file.path} (${badge.label}) \u2014 click to view diff`,children:jsxs("button",{type:"button",className:"grp-sidebar-file-btn",onClick:()=>onOpenDiff(file.path,projectId),children:[jsx2("span",{className:`grp-pill ${badge.toneClass}`,children:badge.code}),jsxs("span",{className:"grp-sidebar-file-meta",children:[jsx2("span",{className:"grp-row-path",children:name}),dir&&jsx2("span",{className:"grp-sidebar-file-dir",children:dir})]})]})})]},file.path)})}),jsxs("form",{onSubmit:e=>{handleQuickCommit(e)},className:"grp-sidebar-composer",children:[jsx2("div",{className:"grp-type-group",children:commitTypes.map(t=>jsx2(HostTooltip,{content:t.desc,children:jsx2("button",{type:"button",className:"grp-chip-btn grp-chip-btn--compact","data-active":commitType===t.key,onClick:()=>setCommitType(t.key),children:t.label})},t.key))}),jsx2(Input,{type:"text",className:"grp-sidebar-subject",value:commitSubject,onChange:e=>setCommitSubject(e.target.value),placeholder:"Commit message...","aria-label":"Quick commit subject"}),jsxs(Button,{type:"submit",variant:"default",size:"xs",className:"grp-sidebar-submit",disabled:committing||!commitSubject.trim(),children:[jsx2(Rocket,{size:12,"aria-hidden":"true"}),jsx2("span",{children:committing?"Committing...":selectedPaths.size>0?`Commit (${selectedPaths.size})`:"Commit"})]})]})]})}import{useEffect as useEffect2,useState as useState2}from"react";import{jsx as jsx3,jsxs as jsxs2}from"react/jsx-runtime";function ReleaseStatusSlot({projectId,sdk,onOpenPilot}){let openPilotSurface=onOpenPilot,[branch,setBranch]=useState2("HEAD"),[dirtyCount,setDirtyCount]=useState2(0),[offline,setOffline]=useState2(!1);return useEffect2(()=>{let alive=!0,refresh=async()=>{try{let overview=await sdk.worker.call("git.overview",{limit:1});if(!alive)return;setBranch(overview?.branch||"HEAD"),setDirtyCount(typeof overview?.dirtyCount=="number"?overview.dirtyCount:Array.isArray(overview?.files)?overview.files.length:0),setOffline(!1)}catch{alive&&setOffline(!0)}};refresh();let unsubEvent=null;return sdk.worker.onEvent(evt=>{alive&&(evt?.event==="git.committed"||evt?.event==="changelog.written")&&refresh()}).then(fn=>{alive?unsubEvent=fn:fn?.()}).catch(()=>{}),()=>{alive=!1,unsubEvent?.()}},[projectId,sdk.worker]),jsx3(HostTooltip,{content:"Open Git Release Pilot (Commit Composer & Release Notes)",children:jsxs2("button",{type:"button",className:"grp-status-btn",onClick:openPilotSurface,children:[jsx3(GitBranch,{size:12,"aria-hidden":"true"}),jsx3("span",{className:"grp-status-label",children:offline?"Release \xB7 offline":`Release \xB7 ${branch} \xB7 ${dirtyCount}`}),!offline&&jsx3("span",{className:"grp-status-dot","data-state":dirtyCount>0?"dirty":"clean","aria-hidden":"true"})]})})}var styles_default=`/**
 * @file examples/plugins/git-release-pilot/src/client/styles.css
 * @implementation Git Release Pilot \u6839\u53D8\u91CF\u3001\u72B6\u6001\u680F\u89E6\u53D1\u5668\u4E0E\u5DE5\u4F5C\u53F0\u4FA7\u8FB9\u680F\u63D2\u69FD\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

[data-plugin-id='community.git-release-pilot'] {
  --grp-radius: var(--radius-sm, 6px);
  --grp-bg: var(--ui-background);
  --grp-fg: var(--ui-foreground);
  --grp-card: var(--ui-card);
  --grp-sidebar: var(--ui-sidebar);
  --grp-muted-bg: var(--ui-muted);
  --grp-muted-fg: var(--ui-muted-foreground);
  --grp-accent: var(--ui-accent);
  --grp-selected: var(--ui-selected);
  --grp-primary: var(--ui-primary);
  --grp-primary-fg: var(--ui-primary-foreground);
  --grp-border: var(--ui-border);
  --grp-success: var(--ui-success);
  --grp-warning: var(--ui-warning);
  --grp-destructive: var(--ui-destructive);
  --grp-info: var(--ui-info);
  --grp-font-body: var(--font-body, system-ui, -apple-system, sans-serif);
  --grp-font-mono: var(
    --font-mono,
    ui-monospace,
    SFMono-Regular,
    Menlo,
    Monaco,
    Consolas,
    monospace
  );

  color: var(--grp-fg);
  font-family: var(--grp-font-body);
}

/* Status Bar Trigger */
[data-plugin-id='community.git-release-pilot'] .grp-status-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 6px;
  border: 1px solid transparent;
  border-radius: var(--grp-radius);
  background: transparent;
  color: inherit;
  font-size: 11px;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.git-release-pilot'] .grp-status-btn:hover {
  background: var(--grp-accent);
}

[data-plugin-id='community.git-release-pilot'] .grp-status-label {
  font-family: var(--grp-font-mono);
  font-weight: 500;
}

[data-plugin-id='community.git-release-pilot'] .grp-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

[data-plugin-id='community.git-release-pilot'] .grp-status-dot[data-state='dirty'] {
  background: var(--grp-warning);
}

[data-plugin-id='community.git-release-pilot'] .grp-status-dot[data-state='clean'] {
  background: var(--grp-success);
}

/* \u2500\u2500 Workbench ide-sidebar Slot (Compact Source Control) \u2500\u2500 */
[data-plugin-id='community.git-release-pilot'].grp-sidebar-root,
[data-plugin-id='community.git-release-pilot'] .grp-sidebar-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  box-sizing: border-box;
  background: transparent;
  color: var(--grp-fg);
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--grp-border);
  flex-shrink: 0;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-branch {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 1;
  font-size: 11.5px;
  font-family: var(--grp-font-mono);
  color: var(--grp-fg);
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-branch-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--grp-border);
  background: color-mix(in srgb, var(--grp-muted-bg) 55%, transparent);
  flex-shrink: 0;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-count,
[data-plugin-id='community.git-release-pilot'] .grp-files-count,
[data-plugin-id='community.git-release-pilot'] .grp-pill {
  font-variant-numeric: tabular-nums;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-count {
  font-size: 11px;
  font-weight: 500;
  color: var(--grp-muted-fg);
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-error {
  margin: 6px 8px 0;
  padding: 5px 8px;
  font-size: 11px;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 4px 6px;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-row {
  padding: 2px 5px;
  cursor: default;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  padding: 2px 0;
  border: none;
  border-radius: calc(var(--grp-radius) - 2px);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-btn:focus-visible {
  outline: 2px solid var(--grp-primary);
  outline-offset: 1px;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-meta {
  display: flex;
  align-items: baseline;
  gap: 5px;
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-meta .grp-row-path {
  flex: 1 1 auto;
  min-width: 0;
  font-weight: 500;
}

[data-plugin-id='community.git-release-pilot']
  .grp-sidebar-file-meta:has(.grp-sidebar-file-dir)
  .grp-row-path {
  flex: 0 1 auto;
  max-width: 68%;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-dir {
  flex: 1 1 0;
  min-width: 0;
  font-size: 10.5px;
  color: var(--grp-muted-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-composer {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--grp-border);
  background: color-mix(in srgb, var(--grp-muted-bg) 45%, transparent);
  flex-shrink: 0;
}

[data-plugin-id='community.git-release-pilot'] .grp-chip-btn--compact {
  padding: 1px 6px;
  font-size: 10.5px;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-subject {
  width: 100%;
  min-width: 0;
  height: 26px;
  font-size: 11.5px;
}

[data-plugin-id='community.git-release-pilot'] .grp-sidebar-submit {
  width: 100%;
  justify-content: center;
}
`;var composer_default=`/**
 * @file examples/plugins/git-release-pilot/src/client/styles/composer.css
 * @implementation Git Release Pilot Diff \u89C6\u56FE\u3001\u63D0\u4EA4\u8868\u5355\u4E0E\u53D1\u5E03\u8BF4\u660E\u63A7\u5236\u680F\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* Right Diff Pane */
[data-plugin-id='community.git-release-pilot'] .grp-diff-pane {
  flex: 1;
  min-width: 0;
}

/* Commit Composer Form */
[data-plugin-id='community.git-release-pilot'] .grp-composer-form {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

[data-plugin-id='community.git-release-pilot'] .grp-composer-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id='community.git-release-pilot'] .grp-type-group {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

[data-plugin-id='community.git-release-pilot'] .grp-chip-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--grp-radius);
  border: 1px solid var(--grp-border);
  background: var(--grp-bg);
  color: var(--grp-muted-fg);
  font-size: 11px;
  font-family: var(--grp-font-mono);
  line-height: 1.4;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.git-release-pilot'] .grp-chip-btn:hover {
  background: var(--grp-accent);
  color: var(--grp-fg);
}

[data-plugin-id='community.git-release-pilot'] .grp-chip-btn[data-active='true'] {
  background: var(--grp-selected);
  border-color: color-mix(in srgb, var(--grp-primary) 35%, transparent);
  color: var(--ui-selected-foreground, var(--grp-fg));
  font-weight: 600;
}

[data-plugin-id='community.git-release-pilot'] .grp-preview-msg {
  font-size: 11px;
  font-family: var(--grp-font-mono);
  color: var(--grp-muted-fg);
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.git-release-pilot'] .grp-composer-inputs {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

[data-plugin-id='community.git-release-pilot'] .grp-scope-input {
  width: 140px;
  height: 28px;
  font-size: 12px;
}

[data-plugin-id='community.git-release-pilot'] .grp-subject-input {
  flex: 1;
  min-width: 180px;
  height: 28px;
  font-size: 12px;
}

/* Release Notes Controls */
[data-plugin-id='community.git-release-pilot'] .grp-release-controls {
  padding: 10px 12px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id='community.git-release-pilot'] .grp-release-left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

[data-plugin-id='community.git-release-pilot'] .grp-release-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id='community.git-release-pilot'] .grp-version-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--grp-muted-fg);
}

[data-plugin-id='community.git-release-pilot'] .grp-version-input {
  width: 148px;
  height: 28px;
  font-size: 12px;
  font-family: var(--grp-font-mono);
}

[data-plugin-id='community.git-release-pilot'] .grp-limit-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

[data-plugin-id='community.git-release-pilot'] .grp-limit-label {
  font-size: 11.5px;
  color: var(--grp-muted-fg);
}

[data-plugin-id='community.git-release-pilot'] .grp-breakdown {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--grp-muted-fg);
}

[data-plugin-id='community.git-release-pilot'] .grp-pre {
  margin: 0;
  padding: 12px 14px;
  font-family: var(--grp-font-mono);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-y: auto;
  max-height: 36vh;
  background: var(--grp-muted-bg);
  color: var(--grp-fg);
  border-radius: calc(var(--grp-radius) + 1px);
  border: 1px solid var(--grp-border);
}

[data-plugin-id='community.git-release-pilot'] .grp-spin {
  animation: grp-spin 0.8s linear infinite;
}

@keyframes grp-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
`;var reduced_motion_default=`/**
 * @file Git Release Pilot \u51CF\u5F31\u52A8\u6001\u6548\u679C\u8986\u76D6\u6837\u5F0F\uFF08\u5FC5\u987B\u4F4D\u4E8E\u6240\u6709\u7EC4\u4EF6\u6837\u5F0F\u4E4B\u540E\u4EE5\u4FDD\u8BC1\u5C42\u53E0\u4F18\u5148\u7EA7\uFF09\u3002
 * @implementation \u5728 prefers-reduced-motion: reduce \u4E0B\u7981\u7528\u65CB\u8F6C\u52A8\u753B\u4E0E\u8FC7\u6E21\u3002
 * @updated 2026-12-26
 */

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.git-release-pilot'] .grp-spin {
    animation: none;
  }

  [data-plugin-id='community.git-release-pilot'] .grp-status-btn,
  [data-plugin-id='community.git-release-pilot'] .grp-tab,
  [data-plugin-id='community.git-release-pilot'] .grp-row,
  [data-plugin-id='community.git-release-pilot'] .grp-chip-btn {
    transition: none;
  }
}
`;var surface_default=`/**
 * @file examples/plugins/git-release-pilot/src/client/styles/surface.css
 * @implementation Git Release Pilot \u4E3B\u9762\u677F\u5E03\u5C40\u3001\u9519\u8BEF\u6A2A\u5E45\u3001\u5361\u7247\u3001\u6587\u4EF6\u5217\u8868\u4E0E\u72B6\u6001\u5FBD\u7AE0\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* Main Surface Layout */
[data-plugin-id='community.git-release-pilot'].grp-surface,
[data-plugin-id='community.git-release-pilot'] .grp-surface {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  padding: 10px 12px;
  box-sizing: border-box;
  overflow: auto;
}

[data-plugin-id='community.git-release-pilot'] .grp-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id='community.git-release-pilot'] .grp-header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id='community.git-release-pilot'] .grp-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id='community.git-release-pilot'] .grp-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: calc(var(--grp-radius) + 1px);
  background: var(--grp-muted-bg);
  border: 1px solid var(--grp-border);
}

[data-plugin-id='community.git-release-pilot'] .grp-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--grp-muted-fg);
  border-radius: var(--grp-radius);
  padding: 3px 9px;
  font-size: 11.5px;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.git-release-pilot'] .grp-tab:hover {
  color: var(--grp-fg);
  background: var(--grp-accent);
}

[data-plugin-id='community.git-release-pilot'] .grp-tab[data-active='true'] {
  background: var(--grp-card);
  border-color: var(--grp-border);
  color: var(--grp-fg);
  font-weight: 500;
  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.06));
}

[data-plugin-id='community.git-release-pilot'] .grp-branch-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--grp-muted-fg);
  font-family: var(--grp-font-mono);
}

/* Error Banner */
[data-plugin-id='community.git-release-pilot'] .grp-error {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--grp-destructive);
  padding: 6px 10px;
  border-radius: var(--grp-radius);
  border: 1px solid color-mix(in srgb, var(--grp-destructive) 35%, transparent);
  background: color-mix(in srgb, var(--grp-destructive) 9%, transparent);
}

/* Panels & Cards */
[data-plugin-id='community.git-release-pilot'] .grp-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

[data-plugin-id='community.git-release-pilot'] .grp-split {
  display: flex;
  gap: 10px;
  min-height: 0;
  align-items: stretch;
}

[data-plugin-id='community.git-release-pilot'] .grp-card {
  border: 1px solid var(--grp-border);
  border-radius: calc(var(--grp-radius) + 2px);
  background: var(--grp-card);
  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.04));
}

[data-plugin-id='community.git-release-pilot'] .grp-card-muted {
  border: 1px solid var(--grp-border);
  border-radius: calc(var(--grp-radius) + 2px);
  background: var(--grp-card);
  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.04));
}

/* Left Changed Files Pane */
[data-plugin-id='community.git-release-pilot'] .grp-files-pane {
  width: 248px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

[data-plugin-id='community.git-release-pilot'] .grp-files-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 5px 8px;
  border-bottom: 1px solid var(--grp-border);
  background: color-mix(in srgb, var(--grp-muted-bg) 65%, var(--grp-card));
}

[data-plugin-id='community.git-release-pilot'] .grp-files-count {
  font-size: 11px;
  font-weight: 600;
  color: var(--grp-muted-fg);
}

[data-plugin-id='community.git-release-pilot'] .grp-files-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

[data-plugin-id='community.git-release-pilot'] .grp-files-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 4px;
  max-height: 28vh;
  overflow-y: auto;
}

[data-plugin-id='community.git-release-pilot'] .grp-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 4px 6px;
  border: none;
  border-radius: calc(var(--grp-radius) - 1px);
  background: transparent;
  color: inherit;
  font-size: 11.5px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition: background-color 100ms ease;
}

[data-plugin-id='community.git-release-pilot'] .grp-row:hover {
  background: var(--grp-accent);
}

[data-plugin-id='community.git-release-pilot'] .grp-row[data-active='true'] {
  background: var(--grp-selected);
  font-weight: 500;
}

[data-plugin-id='community.git-release-pilot'] .grp-row-path {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.git-release-pilot'] .grp-empty-tree {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--grp-muted-fg);
  padding: 10px 6px;
}

[data-plugin-id='community.git-release-pilot'] .grp-empty-icon {
  color: var(--grp-success);
  flex-shrink: 0;
}

[data-plugin-id='community.git-release-pilot'] .grp-checkbox {
  width: 13px;
  height: 13px;
  margin: 0;
  accent-color: var(--grp-primary);
  cursor: pointer;
  flex-shrink: 0;
}

/* Status & Count Pills */
[data-plugin-id='community.git-release-pilot'] .grp-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 0 6px;
  min-width: 18px;
  height: 16px;
  font-size: 10px;
  font-family: var(--grp-font-mono);
  font-weight: 600;
  flex-shrink: 0;
}

[data-plugin-id='community.git-release-pilot'] .grp-pill-neutral {
  background: var(--grp-accent);
  color: var(--grp-muted-fg);
}

[data-plugin-id='community.git-release-pilot'] .grp-pill-warning {
  color: var(--grp-warning);
  background: color-mix(in srgb, var(--grp-warning) 15%, transparent);
}

[data-plugin-id='community.git-release-pilot'] .grp-pill-success {
  color: var(--grp-success);
  background: color-mix(in srgb, var(--grp-success) 15%, transparent);
}

[data-plugin-id='community.git-release-pilot'] .grp-pill-destructive {
  color: var(--grp-destructive);
  background: color-mix(in srgb, var(--grp-destructive) 15%, transparent);
}

[data-plugin-id='community.git-release-pilot'] .grp-pill-info {
  color: var(--grp-info);
  background: color-mix(in srgb, var(--grp-info) 15%, transparent);
}
`;import{useCallback as useCallback2,useEffect as useEffect3,useMemo as useMemo3,useRef as useRef2,useState as useState3}from"react";import{jsx as jsx4,jsxs as jsxs3}from"react/jsx-runtime";function CommitComposerTab({Button,Input,Checkbox,DiffBlock,files,selectedPaths,activeFilePath,loadingOverview,diffText,loadingDiff,commitType,commitScope,commitSubject,committing,formattedCommitMessage,setActiveFilePath,toggleFileSelection,selectAllFiles,selectNoFiles,setCommitType,setCommitScope,setCommitSubject,handleStageAndCommit}){return jsxs3("div",{className:"grp-section",children:[jsxs3("div",{className:"grp-split",children:[jsxs3("div",{className:"grp-card grp-files-pane",children:[jsxs3("div",{className:"grp-files-header",children:[jsxs3("span",{className:"grp-files-count",children:[selectedPaths.size,"/",files.length," selected"]}),jsxs3("div",{className:"grp-files-actions",children:[jsx4(Button,{type:"button",variant:"ghost",size:"xs",onClick:selectAllFiles,disabled:files.length===0,children:"All"}),jsx4(Button,{type:"button",variant:"ghost",size:"xs",onClick:selectNoFiles,disabled:selectedPaths.size===0,children:"None"})]})]}),jsxs3("div",{className:"grp-files-list",children:[jsxs3("button",{type:"button",className:"grp-row","data-active":activeFilePath==="",onClick:()=>setActiveFilePath(""),children:[jsx4(FileDiff,{size:13,"aria-hidden":"true"}),jsx4("span",{className:"grp-row-path",children:"All Changes"}),jsx4("span",{className:"grp-pill grp-pill-neutral",children:files.length})]}),files.length===0?jsxs3("div",{className:"grp-empty-tree",children:[!loadingOverview&&jsx4(CircleCheck,{size:13,className:"grp-empty-icon","aria-hidden":"true"}),jsx4("span",{children:loadingOverview?"Loading Git status...":"Working tree clean."})]}):files.map(file=>{let badge=gitStatusBadge(file),checked=selectedPaths.has(file.path);return jsxs3("div",{className:"grp-row grp-sidebar-row","data-active":activeFilePath===file.path,children:[jsx4(Checkbox,{className:"grp-checkbox",checked,onCheckedChange:()=>toggleFileSelection(file.path),"aria-label":`Select ${file.path} for commit`}),jsx4(HostTooltip,{content:`${file.path} (${badge.label})`,children:jsxs3("button",{type:"button",className:"grp-sidebar-file-btn",onClick:()=>setActiveFilePath(file.path),children:[jsx4("span",{className:`grp-pill ${badge.toneClass}`,children:badge.code}),jsx4("span",{className:"grp-row-path",children:file.path})]})})]},file.path)})]})]}),jsx4("div",{className:"grp-diff-pane",children:jsx4(DiffBlock,{diff:diffText||"",filePath:activeFilePath||"All Working Tree Changes",defaultMode:"unified",labels:{empty:loadingDiff?"Loading diff...":"No diff output for this selection."}})})]}),jsxs3("form",{onSubmit:e=>{handleStageAndCommit(e)},className:"grp-card-muted grp-composer-form",children:[jsxs3("div",{className:"grp-composer-top",children:[jsx4("div",{className:"grp-type-group",children:COMMIT_TYPES.map(t=>jsx4(HostTooltip,{content:t.desc,children:jsx4("button",{type:"button",className:"grp-chip-btn","data-active":commitType===t.key,onClick:()=>setCommitType(t.key),children:t.label})},t.key))}),formattedCommitMessage&&jsx4(HostTooltip,{content:formattedCommitMessage,children:jsx4("span",{className:"grp-preview-msg",children:formattedCommitMessage})})]}),jsxs3("div",{className:"grp-composer-inputs",children:[jsx4(Input,{type:"text",className:"grp-scope-input",value:commitScope,onChange:e=>setCommitScope(e.target.value),placeholder:"scope (optional)","aria-label":"Commit scope"}),jsx4(Input,{type:"text",className:"grp-subject-input",value:commitSubject,onChange:e=>setCommitSubject(e.target.value),placeholder:"Commit subject (imperative summary)...","aria-label":"Commit subject"}),jsxs3(Button,{type:"submit",variant:"default",size:"sm",disabled:committing||!commitSubject.trim(),children:[jsx4(Rocket,{size:13,"aria-hidden":"true"}),jsx4("span",{children:committing?"Committing...":selectedPaths.size>0?`Stage (${selectedPaths.size}) & Commit`:"Stage & Commit"})]})]})]})]})}import{jsx as jsx5,jsxs as jsxs4}from"react/jsx-runtime";function ReleaseNotesTab({Badge,Button,Input,releaseVersion,commitLimit,changelogMarkdown,changelogTotal,groupBadges,loadingChangelog,copiedMarkdown,writingChangelog,setReleaseVersion,setCommitLimit,handleCopyChangelog,handleWriteChangelog}){return jsxs4("div",{className:"grp-section",children:[jsxs4("div",{className:"grp-card-muted grp-release-controls",children:[jsxs4("div",{className:"grp-release-left",children:[jsxs4("label",{className:"grp-version-label",children:[jsx5("span",{children:"Version"}),jsx5(Input,{type:"text",className:"grp-version-input",value:releaseVersion,onChange:e=>setReleaseVersion(e.target.value),placeholder:"Unreleased or v1.2.0","aria-label":"Release version"})]}),jsxs4("div",{className:"grp-limit-group",children:[jsx5("span",{className:"grp-limit-label",children:"Commits:"}),COMMIT_LIMIT_OPTIONS.map(n=>jsx5("button",{type:"button",className:"grp-chip-btn","data-active":commitLimit===n,onClick:()=>setCommitLimit(n),children:n},n))]})]}),jsxs4("div",{className:"grp-release-right",children:[jsxs4(Button,{type:"button",variant:"outline",size:"sm",onClick:handleCopyChangelog,disabled:!changelogMarkdown||loadingChangelog,children:[copiedMarkdown?jsx5(Check,{size:13,"aria-hidden":"true"}):jsx5(Copy,{size:13,"aria-hidden":"true"}),jsx5("span",{children:copiedMarkdown?"Copied":"Copy Markdown"})]}),jsxs4(Button,{type:"button",variant:"default",size:"sm",onClick:()=>{handleWriteChangelog()},disabled:writingChangelog||loadingChangelog||!changelogMarkdown,children:[jsx5(Save,{size:13,"aria-hidden":"true"}),jsx5("span",{children:writingChangelog?"Writing...":"Write CHANGELOG.md"})]})]})]}),jsxs4("div",{className:"grp-breakdown",children:[jsx5(FileText,{size:13,"aria-hidden":"true"}),jsxs4("span",{children:[changelogTotal," commit(s) analyzed"]}),groupBadges.map(([groupKey,count])=>jsxs4(Badge,{variant:"secondary",children:[groupKey,": ",count]},groupKey))]}),jsx5("pre",{className:"grp-pre",children:loadingChangelog?"Generating Conventional Changelog preview...":changelogMarkdown||"No commits found."})]})}import{jsx as jsx6,jsxs as jsxs5}from"react/jsx-runtime";function ReleasePilotSurface({refreshSeq,projectId,params,sdk,pendingDiffStore,DiffBlock,Button,Badge,Input,Checkbox}){let initialDiffPath=useMemo3(()=>{let fromParams=parseOpenDiffArgs(params).path;return fromParams||(pendingDiffStore.getLatest(projectId)?.path??"")},[params,pendingDiffStore,projectId]),[activeTab,setActiveTab]=useState3("composer"),[branch,setBranch]=useState3("HEAD"),[files,setFiles]=useState3([]),[selectedPaths,setSelectedPaths]=useState3(()=>new Set),[activeFilePath,setActiveFilePath]=useState3(initialDiffPath),[diffText,setDiffText]=useState3(""),[loadingOverview,setLoadingOverview]=useState3(!1),[loadingDiff,setLoadingDiff]=useState3(!1),[error,setError]=useState3(""),[localRefresh,setLocalRefresh]=useState3(0),projectGenRef=useRef2(0),overviewGenRef=useRef2(0),changelogGenRef=useRef2(0),explicitDiffPathRef=useRef2(initialDiffPath),prevProjectIdRef=useRef2(projectId),initializedSelectionRef=useRef2(!1),copyTimerRef=useRef2(null),[commitType,setCommitType]=useState3("feat"),[commitScope,setCommitScope]=useState3(""),[commitSubject,setCommitSubject]=useState3(""),[committing,setCommitting]=useState3(!1),[releaseVersion,setReleaseVersion]=useState3("Unreleased"),[commitLimit,setCommitLimit]=useState3(20),[changelogMarkdown,setChangelogMarkdown]=useState3(""),[changelogCounts,setChangelogCounts]=useState3({}),[changelogTotal,setChangelogTotal]=useState3(0),[loadingChangelog,setLoadingChangelog]=useState3(!1),[writingChangelog,setWritingChangelog]=useState3(!1),[copiedMarkdown,setCopiedMarkdown]=useState3(!1);useEffect3(()=>()=>{projectGenRef.current+=1,copyTimerRef.current&&(clearTimeout(copyTimerRef.current),copyTimerRef.current=null)},[]),useEffect3(()=>pendingDiffStore.subscribe(req=>{req.projectId!==null&&req.projectId!==projectId||(pendingDiffStore.consume(projectId),explicitDiffPathRef.current=req.path,setActiveTab("composer"),setActiveFilePath(req.path),setLocalRefresh(n=>n+1))}),[pendingDiffStore,projectId]),useEffect3(()=>{let paramPath=parseOpenDiffArgs(params).path;if(paramPath){pendingDiffStore.consume(projectId),explicitDiffPathRef.current=paramPath,setActiveTab("composer"),setActiveFilePath(paramPath);return}let pending=pendingDiffStore.consume(projectId);pending&&(explicitDiffPathRef.current=pending.path,setActiveTab("composer"),setActiveFilePath(pending.path))},[params,pendingDiffStore,projectId]);let loadOverview=useCallback2(async()=>{let gen=++overviewGenRef.current;setLoadingOverview(!0),setError("");try{let res=await sdk.worker.call("git.overview",{limit:30});if(overviewGenRef.current!==gen)return;let nextFiles=Array.isArray(res?.files)?res.files:[];setBranch(res?.branch||"HEAD"),setFiles(nextFiles),setSelectedPaths(prev=>{let validPaths=new Set(nextFiles.map(f=>f.path));if(!initializedSelectionRef.current)return initializedSelectionRef.current=!0,validPaths;let next=new Set;for(let p of prev)validPaths.has(p)&&next.add(p);return next}),setActiveFilePath(prev=>prev&&(nextFiles.some(f=>f.path===prev)||explicitDiffPathRef.current===prev)?prev:nextFiles[0]?.path||"")}catch(err){if(overviewGenRef.current!==gen)return;setError(getErrorMessage(err))}finally{overviewGenRef.current===gen&&setLoadingOverview(!1)}},[sdk.worker]);useEffect3(()=>(overviewGenRef.current+=1,changelogGenRef.current+=1,prevProjectIdRef.current!==projectId&&(prevProjectIdRef.current=projectId,projectGenRef.current+=1,explicitDiffPathRef.current="",initializedSelectionRef.current=!1,copyTimerRef.current&&(clearTimeout(copyTimerRef.current),copyTimerRef.current=null),setBranch("HEAD"),setFiles([]),setSelectedPaths(new Set),setActiveFilePath(""),setDiffText(""),setError(""),setCommitSubject(""),setCommitScope(""),setCommitting(!1),setWritingChangelog(!1),setCopiedMarkdown(!1),setChangelogMarkdown(""),setChangelogCounts({}),setChangelogTotal(0)),loadOverview(),()=>{overviewGenRef.current+=1,changelogGenRef.current+=1}),[loadOverview,refreshSeq,localRefresh,projectId]),useEffect3(()=>{if(activeTab!=="composer")return;let alive=!0;return setLoadingDiff(!0),sdk.worker.call("git.fileDiff",activeFilePath?{path:activeFilePath}:{}).then(res=>{alive&&setDiffText(String(res?.diff??""))}).catch(err=>{alive&&setError(getErrorMessage(err))}).finally(()=>{alive&&setLoadingDiff(!1)}),()=>{alive=!1}},[activeTab,activeFilePath,refreshSeq,localRefresh,projectId,sdk.worker]);let loadChangelogPreview=useCallback2(async()=>{let gen=++changelogGenRef.current;setLoadingChangelog(!0),setError("");try{let res=await sdk.worker.call("release.previewChangelog",{version:releaseVersion,limit:commitLimit});if(changelogGenRef.current!==gen)return;setChangelogMarkdown(String(res?.markdown??"")),setChangelogCounts(res?.groupCounts&&typeof res.groupCounts=="object"?res.groupCounts:{}),setChangelogTotal(Number(res?.totalCommits||0))}catch(err){if(changelogGenRef.current!==gen)return;setError(getErrorMessage(err))}finally{changelogGenRef.current===gen&&setLoadingChangelog(!1)}},[releaseVersion,commitLimit,sdk.worker]);useEffect3(()=>{activeTab==="release"&&loadChangelogPreview()},[activeTab,loadChangelogPreview,refreshSeq,localRefresh,projectId]);let toggleFileSelection=filePath=>{setSelectedPaths(prev=>{let next=new Set(prev);return next.has(filePath)?next.delete(filePath):next.add(filePath),next})},selectAllFiles=()=>{setSelectedPaths(new Set(files.map(f=>f.path)))},selectNoFiles=()=>{setSelectedPaths(new Set)},formattedCommitMessage=useMemo3(()=>{let subject=commitSubject.trim();if(!subject)return"";let scope=commitScope.trim();return scope?`${commitType}(${scope}): ${subject}`:`${commitType}: ${subject}`},[commitType,commitScope,commitSubject]),handleStageAndCommit=async e=>{if(e.preventDefault(),!formattedCommitMessage){sdk.ui.toast({message:"Enter a commit subject before committing.",tone:"warning",durationMs:2200});return}let gen=projectGenRef.current;setCommitting(!0),setError("");try{let paths=[...selectedPaths],res=await sdk.worker.call("git.stageAndCommit",{paths,message:formattedCommitMessage});if(projectGenRef.current!==gen)return;let shortOid=String(res?.oid||"").slice(0,7);sdk.ui.toast({message:shortOid?`Committed ${shortOid}: ${formattedCommitMessage}`:`Committed: ${formattedCommitMessage}`,tone:"success",durationMs:2800}),setCommitSubject(""),setCommitScope(""),initializedSelectionRef.current=!1,setLocalRefresh(n=>n+1)}catch(err){if(projectGenRef.current!==gen)return;let msg=getErrorMessage(err);setError(msg),sdk.ui.toast({message:"Commit failed",detail:msg,tone:"error",durationMs:3600})}finally{projectGenRef.current===gen&&setCommitting(!1)}},handleCopyChangelog=()=>{changelogMarkdown&&copyText(changelogMarkdown).then(()=>{setCopiedMarkdown(!0),sdk.ui.toast({message:"Copied release notes Markdown to clipboard.",tone:"success",durationMs:1800}),copyTimerRef.current&&clearTimeout(copyTimerRef.current),copyTimerRef.current=setTimeout(()=>{setCopiedMarkdown(!1),copyTimerRef.current=null},1600)}).catch(()=>{sdk.ui.toast({message:"Clipboard unavailable in this environment.",tone:"warning",durationMs:2200})})},handleWriteChangelog=async()=>{let gen=projectGenRef.current;setWritingChangelog(!0),setError("");try{let res=await sdk.worker.call("release.writeChangelog",{version:releaseVersion,limit:commitLimit,markdown:changelogMarkdown});if(projectGenRef.current!==gen)return;sdk.ui.toast({message:res?.created?`Created CHANGELOG.md (${res.version||releaseVersion})`:`Updated CHANGELOG.md (${res?.version||releaseVersion})`,tone:"success",durationMs:2600}),setLocalRefresh(n=>n+1)}catch(err){if(projectGenRef.current!==gen)return;let msg=getErrorMessage(err);setError(msg),sdk.ui.toast({message:"Failed to write CHANGELOG.md",detail:msg,tone:"error",durationMs:3600})}finally{projectGenRef.current===gen&&setWritingChangelog(!1)}},groupBadges=useMemo3(()=>Object.entries(changelogCounts).filter(([,count])=>Number(count)>0),[changelogCounts]),isRefreshing=loadingOverview||loadingDiff||loadingChangelog;return jsxs5("div",{"data-plugin-id":PLUGIN_ID,className:"grp-surface",children:[jsxs5("div",{className:"grp-header",children:[jsxs5("div",{className:"grp-header-left",children:[jsxs5("div",{className:"grp-tabs",role:"tablist","aria-label":"Git Release Pilot views",children:[jsxs5("button",{type:"button",role:"tab","aria-selected":activeTab==="composer",className:"grp-tab","data-active":activeTab==="composer",onClick:()=>setActiveTab("composer"),children:[jsx6(GitCommitHorizontal,{size:13,"aria-hidden":"true"}),jsx6("span",{children:"Commit Composer"}),files.length>0&&jsx6("span",{className:"grp-pill grp-pill-warning",children:files.length})]}),jsxs5("button",{type:"button",role:"tab","aria-selected":activeTab==="release",className:"grp-tab","data-active":activeTab==="release",onClick:()=>setActiveTab("release"),children:[jsx6(Tag,{size:13,"aria-hidden":"true"}),jsx6("span",{children:"Release Notes"})]})]}),jsxs5("span",{className:"grp-branch-pill",children:[jsx6(GitBranch,{size:12,"aria-hidden":"true"}),jsx6("span",{children:branch})]})]}),jsxs5("div",{className:"grp-header-actions",children:[sdk.workbench?.git?.isAvailable?.()&&jsxs5(Button,{type:"button",variant:"outline",size:"xs",onClick:()=>{(activeTab==="release"?sdk.workbench.git.openPanel?.({tab:"history"}):activeFilePath?sdk.workbench.git.openDiff?.({path:activeFilePath}):sdk.workbench.git.openPanel?.({tab:"files"}))?.then(res=>{res.ok||sdk.ui.toast({message:res.message||"Unable to open host Git panel.",tone:"warning",durationMs:2200})}).catch(err=>{sdk.ui.toast({message:err instanceof Error?err.message:"Unable to open host Git panel.",tone:"warning",durationMs:2200})})},title:"Open in Workbench Git Panel",children:[jsx6(ExternalLink,{size:12,"aria-hidden":"true"}),jsx6("span",{children:"Host Git"})]}),jsx6(Button,{type:"button",variant:"ghost",size:"icon-xs",onClick:()=>setLocalRefresh(n=>n+1),title:"Refresh Git state","aria-label":"Refresh Git state",children:jsx6(RefreshCw,{size:13,className:isRefreshing?"grp-spin":void 0,"aria-hidden":"true"})})]})]}),error&&jsxs5("div",{className:"grp-error",role:"alert",children:[jsx6(TriangleExclamationPoint,{size:14,"aria-hidden":"true"}),jsx6("span",{children:error})]}),activeTab==="composer"?jsx6(CommitComposerTab,{Button,Input,Checkbox,DiffBlock,files,selectedPaths,activeFilePath,loadingOverview,diffText,loadingDiff,commitType,commitScope,commitSubject,committing,formattedCommitMessage,setActiveFilePath,toggleFileSelection,selectAllFiles,selectNoFiles,setCommitType,setCommitScope,setCommitSubject,handleStageAndCommit}):jsx6(ReleaseNotesTab,{Badge,Button,Input,releaseVersion,commitLimit,changelogMarkdown,changelogTotal,groupBadges,loadingChangelog,copiedMarkdown,writingChangelog,setReleaseVersion,setCommitLimit,handleCopyChangelog,handleWriteChangelog})]})}import{jsx as jsx7}from"react/jsx-runtime";var stylesText=[styles_default,surface_default,composer_default,reduced_motion_default].join(`

`);function injectStyles(){if(typeof document>"u")return()=>{};let styleEl=document.head.querySelector(STYLE_SELECTOR);return styleEl||(styleEl=document.createElement("style"),styleEl.setAttribute("data-atelier-plugin",PLUGIN_ID),styleEl.textContent=stylesText,document.head.appendChild(styleEl)),()=>{let existing=document.head.querySelector(STYLE_SELECTOR);existing&&existing.remove()}}var activeCleanup=null;function activate(sdk){setPluginHostTooltip(sdk),activeCleanup?.();let disposeStyles=injectStyles(),pendingDiffStore=createPendingDiffStore(),disposeAll=()=>{pendingDiffStore.clear(),disposeStyles(),activeCleanup===disposeAll&&(activeCleanup=null)};activeCleanup=disposeAll;let DiffBlock=sdk.ui.components.DiffBlock,Button=sdk.ui.components.Button,Badge=sdk.ui.components.Badge,Input=sdk.ui.components.Input,Checkbox=sdk.ui.components.Checkbox,openPilotSurface=()=>{sdk.ui.openSurface({surfaceId:"release-pilot",resourceKey:"release-pilot",title:"Git Release Pilot"})},openDiffSurface=(filePath,targetProjectId)=>{let cleanPath=typeof filePath=="string"?filePath.trim():"";return pendingDiffStore.publish(cleanPath,targetProjectId??null),sdk.ui.openSurface({surfaceId:"release-pilot",resourceKey:"release-pilot",title:"Git Release Pilot",params:cleanPath?{path:cleanPath,tab:"composer"}:{tab:"composer"}}),{opened:!0,path:cleanPath||null}};return sdk.ui.registerSlot({id:"git-changes",slot:"ide-sidebar",title:"Source Control",label:"Git",icon:"git-branch",order:30,keepAlive:!0,projectScoped:!0,render:({projectId})=>jsx7(GitSidebarSlot,{pluginId:PLUGIN_ID,projectId,sdk,Button,Input,Checkbox,commitTypes:COMMIT_TYPES,getStatusBadge:gitStatusBadge,getErrorMessage,onOpenDiff:(path,targetProjectId)=>{openDiffSurface(path,targetProjectId)},onOpenStudio:openPilotSurface})}),sdk.ui.registerSlot({id:"release-status",slot:"status-bar",title:"Git Release Pilot",order:35,render:props=>jsx7(ReleaseStatusSlot,{...props,sdk,onOpenPilot:openPilotSurface})}),sdk.ui.registerSurface({id:"release-pilot",title:"Git Release Pilot",singleton:!0,hostGroup:"ide-main",render:props=>jsx7(ReleasePilotSurface,{...props,sdk,pendingDiffStore,DiffBlock,Button,Badge,Input,Checkbox})}),sdk.ui.registerCommand({id:"open-pilot",title:"Git Release Pilot: Open Commit & Release Studio",titleZh:"Git \u53D1\u5E03\u52A9\u624B\uFF1A\u6253\u5F00\u63D0\u4EA4\u4E0E\u53D1\u5E03\u53F0",description:"Review changes, craft commits, and manage releases",descriptionZh:"\u67E5\u770B\u53D8\u66F4\u3001\u751F\u6210\u63D0\u4EA4\u8BF4\u660E\u5E76\u7BA1\u7406\u7248\u672C\u53D1\u5E03",run:()=>openPilotSurface()}),sdk.ui.registerCommand({id:"open-diff",title:"Git Release Pilot: Open File Diff",titleZh:"Git \u53D1\u5E03\u52A9\u624B\uFF1A\u6253\u5F00\u6587\u4EF6\u5DEE\u5F02",description:"Inspect file changes inside Git Release Pilot",descriptionZh:"\u5728\u63D0\u4EA4\u4E0E\u53D1\u5E03\u53F0\u4E2D\u67E5\u770B\u6587\u4EF6\u53D8\u66F4\u5DEE\u5F02",run:args=>{let{path,projectId:targetProjectId}=parseOpenDiffArgs(args);return openDiffSurface(path,targetProjectId)}}),disposeAll}function deactivate(){clearPluginHostTooltip(),activeCleanup?.(),activeCleanup=null}export{activate,deactivate};
