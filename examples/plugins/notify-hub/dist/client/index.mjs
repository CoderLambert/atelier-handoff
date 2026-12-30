// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.
var PLUGIN_ID="community.notify-hub",STORAGE_KEY="notify-hub-config";function formatTime(iso){if(!iso)return"\u2014";try{let d=new Date(iso);return Number.isNaN(d.getTime())?String(iso):d.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"})}catch{return String(iso)}}function stripSecretsForStorage(cfg){return{enabled:cfg?.enabled!==!1,onlyOnError:!!cfg?.onlyOnError,channels:Array.isArray(cfg?.channels)?cfg.channels.map(ch=>({id:String(ch.id||""),provider:String(ch.provider||"custom"),label:String(ch.label||""),enabled:ch.enabled!==!1,maskedUrl:String(ch.maskedUrl||""),hasToken:!!ch.hasToken})):[]}}function toErrorMessage(err){return err instanceof Error&&err.message?err.message:String(err)}function createNotifyConfigClient(sdk){let sharedConfig={enabled:!0,onlyOnError:!1,channels:[]},hydratedScope=null,listeners=new Set;function scopeKey(projectId){return projectId?`project:${projectId}`:"global"}function broadcastConfig(next){sharedConfig={enabled:next?.enabled!==!1,onlyOnError:!!next?.onlyOnError,channels:Array.isArray(next?.channels)?next.channels:[]};for(let fn of listeners)fn(sharedConfig)}async function persistMetadata(projectId,cfg){try{await sdk.storage.put(STORAGE_KEY,stripSecretsForStorage(cfg),scopeKey(projectId))}catch{}}async function hydrateConfig(projectId,force=!1){let scope=scopeKey(projectId);try{if(force||hydratedScope!==scope){let stored=await sdk.storage.get(STORAGE_KEY,scope);if(stored?.value&&typeof stored.value=="object"){let synced=await sdk.worker.call("config.save",stripSecretsForStorage(stored.value));return hydratedScope=scope,broadcastConfig(synced),synced}hydratedScope=scope}let live=await sdk.worker.call("config.get",{});return broadcastConfig(live),live}catch{return sharedConfig}}return{getSharedConfig:()=>sharedConfig,subscribe:listener=>(listeners.add(listener),()=>listeners.delete(listener)),broadcastConfig,persistMetadata,hydrateConfig}}import{useCallback,useEffect,useState}from"react";import{forwardRef as forwardRef2,createElement as createElement3}from"react";var toKebabCase=string=>string?.replace(/([a-z0-9])([A-Z])/g,"$1-$2").toLowerCase();function toLucideIconData(iconName,iconNode,aliases=[]){if(iconNode==null)throw new Error("[lucide]: iconNode is required when icon name is used");return{name:toKebabCase(iconName),size:24,node:iconNode,...aliases.length>0?{aliases}:{}}}var toCamelCase=string=>{let out="",upperNext=!1;for(let ch of string){if(ch==="-"||ch==="_"||ch<=" "){upperNext=out.length>0;continue}out.length===0?out+=ch.toLowerCase():out+=upperNext?ch.toUpperCase():ch,upperNext=!1}return out};var toPascalCase=string=>{let camelCase=toCamelCase(string);return camelCase.charAt(0).toUpperCase()+camelCase.slice(1)};import{forwardRef,createElement as createElement2}from"react";var mergeClasses=(...classes)=>{let tokens=new Set;for(let cls of classes)if(typeof cls=="string")for(let token of cls.split(/\s+/))token&&tokens.add(token);return[...tokens].join(" ")};var defaultAttributes={xmlns:"http://www.w3.org/2000/svg",width:24,height:24,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"};function isDefined(value){return value!=null}function buildLucideIconNode(icon,params={}){let attributeNames=params.attributeNames??{},getAttributeName=attributeName=>attributeNames[attributeName]??attributeName,viewBoxWidth=icon.size??icon.width??defaultAttributes.width,viewBoxHeight=icon.size??icon.height??defaultAttributes.height,aliasClassNames=icon.aliases?.filter(alias=>typeof alias=="string"&&alias.trim()!=="").map(alias=>`lucide-${alias}`)??[],iconClassNames=[...icon.name?[`lucide-${icon.name}`]:[],...aliasClassNames],classNamesFromClassName=params.className?.split(" ").filter(Boolean)??[],className=params.includeDefaultClasses===!1?mergeClasses(...classNamesFromClassName):mergeClasses("lucide",...iconClassNames,...classNamesFromClassName),calculatedStrokeWidth=params.absoluteStrokeWidth?Number(params.strokeWidth??defaultAttributes["stroke-width"])*Number(icon.size??icon.width??defaultAttributes.width)/Number(params.size??params.width??defaultAttributes.width):params.strokeWidth??defaultAttributes["stroke-width"];return["svg",{...Object.entries(defaultAttributes).reduce((attrs,[attrName,value])=>(attrs[getAttributeName(attrName)]=value,attrs),{}),..."color"in params&&params.color&&{[getAttributeName("stroke")]:params.color},..."size"in params&&isDefined(params.size)&&{[getAttributeName("width")]:params.size,[getAttributeName("height")]:params.size},..."width"in params&&isDefined(params.width)&&{[getAttributeName("width")]:params.width},..."height"in params&&isDefined(params.height)&&{[getAttributeName("height")]:params.height},[getAttributeName("stroke-width")]:calculatedStrokeWidth,...className&&{[getAttributeName("class")]:className},[getAttributeName("viewBox")]:`0 0 ${viewBoxWidth} ${viewBoxHeight}`,...params.hasA11yProp===!1?{[getAttributeName("aria-hidden")]:"true"}:{},..."attributes"in params&&params.attributes},icon.node.map(child=>{let[name,attrs,children]=child,nextAttrs=params.nonScalingStroke?{[getAttributeName("vector-effect")]:"non-scaling-stroke",...attrs}:attrs;return children?[name,nextAttrs,children]:[name,nextAttrs]})]}function buildLucideIconForReact(icon,params={}){return buildLucideIconNode(icon,{...params,attributeNames:{...params.attributeNames,class:"className","stroke-width":"strokeWidth","stroke-linecap":"strokeLinecap","stroke-linejoin":"strokeLinejoin","vector-effect":"vectorEffect"}})}var hasA11yProp=props=>{if(props==null||typeof props!="object")return!1;for(let prop in props)if(Object.prototype.hasOwnProperty.call(props,prop)&&(prop.startsWith("aria-")||prop==="role"||prop==="title")&&props[prop]!=null)return!0;return!1};import{createContext,useContext,useMemo,createElement}from"react";var LucideContext=createContext({});var useLucideContext=()=>useContext(LucideContext);var Icon=forwardRef(({color,size,width,height,strokeWidth,absoluteStrokeWidth,nonScalingStroke,className="",children,iconNode=[],icon={node:iconNode,aliases:[],size:24},...rest},ref)=>{let{size:contextSize=24,strokeWidth:contextStrokeWidth=2,absoluteStrokeWidth:contextAbsoluteStrokeWidth=!1,nonScalingStroke:contextNonScalingStroke=!1,color:contextColor="currentColor",className:contextClass=""}=useLucideContext()??{},hasAccessibleProp=!!children||hasA11yProp(rest),[name,svgAttributes,builtIconNode=[]]=buildLucideIconForReact(icon,{color:color??contextColor,width:width??size??contextSize,height:height??size??contextSize,strokeWidth:strokeWidth??contextStrokeWidth,absoluteStrokeWidth:absoluteStrokeWidth??contextAbsoluteStrokeWidth,nonScalingStroke:nonScalingStroke??contextNonScalingStroke,className:mergeClasses(contextClass,className),hasA11yProp:hasAccessibleProp,attributes:rest});return createElement2(name,{ref,...svgAttributes},[...builtIconNode.map(([tag,attrs])=>createElement2(tag,attrs)),...Array.isArray(children)?children:[children]])});function createLucideIcon(iconDataOrName,iconNode=[],aliases=[]){let iconData=typeof iconDataOrName=="string"?toLucideIconData(iconDataOrName,iconNode,aliases):iconDataOrName,Component=forwardRef2(({className,...props},ref)=>createElement3(Icon,{ref,icon:iconData,className,...props}));return iconData.name&&(Component.displayName=toPascalCase(iconData.name)),Component}var __iconData={name:"bell-ring",size:24,node:[["path",{d:"M10.268 21a2 2 0 0 0 3.464 0",key:"vwvbt9"}],["path",{d:"M22 8c0-2.3-.8-4.3-2-6",key:"5bb3ad"}],["path",{d:"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326",key:"11g9vi"}],["path",{d:"M4 2C2.8 3.7 2 5.7 2 8",key:"tap9e0"}]]};__iconData.node;var BellRing=createLucideIcon(__iconData);var __iconData2={name:"bell",size:24,node:[["path",{d:"M10.268 21a2 2 0 0 0 3.464 0",key:"vwvbt9"}],["path",{d:"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326",key:"11g9vi"}]]};__iconData2.node;var Bell=createLucideIcon(__iconData2);var __iconData3={name:"circle-check",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"m16 9-5.5 5.5L8 12",key:"xofnsj"}]],aliases:["check-circle-2"]};__iconData3.node;var CircleCheck=createLucideIcon(__iconData3);var __iconData4={name:"circle-exclamation-point",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["line",{x1:"12",x2:"12",y1:"8",y2:"12",key:"1pkeuh"}],["line",{x1:"12",x2:"12.01",y1:"16",y2:"16",key:"4dfq90"}]],aliases:["alert-circle","circle-alert"]};__iconData4.node;var CircleExclamationPoint=createLucideIcon(__iconData4);var __iconData5={name:"circle-x",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"m15 9-6 6",key:"1uzhvr"}],["path",{d:"m9 9 6 6",key:"z0biqf"}]],aliases:["x-circle"]};__iconData5.node;var CircleX=createLucideIcon(__iconData5);var __iconData6={name:"lock",size:24,node:[["rect",{width:"18",height:"11",x:"3",y:"11",rx:"2",ry:"2",key:"1w4ew1"}],["path",{d:"M7 11V7a5 5 0 0 1 10 0v4",key:"fwvmzm"}]]};__iconData6.node;var Lock=createLucideIcon(__iconData6);var __iconData7={name:"plus",size:24,node:[["path",{d:"M5 12h14",key:"1ays0h"}],["path",{d:"M12 5v14",key:"s699le"}]]};__iconData7.node;var Plus=createLucideIcon(__iconData7);var __iconData8={name:"refresh-cw",size:24,node:[["path",{d:"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",key:"v9h5vc"}],["path",{d:"M21 3v5h-5",key:"1q7to0"}],["path",{d:"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",key:"3uifl3"}],["path",{d:"M8 16H3v5",key:"1cv678"}]]};__iconData8.node;var RefreshCw=createLucideIcon(__iconData8);var __iconData9={name:"send",size:24,node:[["path",{d:"M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z",key:"1ffxy3"}],["path",{d:"m21.854 2.147-10.94 10.939",key:"12cjpa"}]]};__iconData9.node;var Send=createLucideIcon(__iconData9);var __iconData10={name:"trash",size:24,node:[["path",{d:"M10 11v6",key:"nco0om"}],["path",{d:"M14 11v6",key:"outv1u"}],["path",{d:"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",key:"miytrc"}],["path",{d:"M3 6h18",key:"d0wm0j"}],["path",{d:"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",key:"e791ji"}]],aliases:["trash-2"]};__iconData10.node;var Trash=createLucideIcon(__iconData10);var PROVIDERS=[{id:"slack",label:"Slack",placeholder:"https://hooks.slack.com/services/T000/B000/XXX",tokenHint:"Optional Bearer token"},{id:"discord",label:"Discord",placeholder:"https://discord.com/api/webhooks/123456/token",tokenHint:"Optional Bearer token"},{id:"feishu",label:"Feishu (Lark)",placeholder:"https://open.feishu.cn/open-apis/bot/v2/hook/xxx",tokenHint:"Optional signing secret"},{id:"dingtalk",label:"DingTalk",placeholder:"https://oapi.dingtalk.com/robot/send?access_token=xxx",tokenHint:"Optional SEC... signing secret"},{id:"custom",label:"Custom JSON",placeholder:"https://example.com/webhooks/atelier",tokenHint:"Optional Bearer token"}],PROVIDER_LABELS=Object.fromEntries(PROVIDERS.map(p=>[p.id,p.label]));import{jsx,jsxs}from"react/jsx-runtime";function AddChannelForm({HostButton,HostInput,provider,selectedProviderMeta,label,webhookUrl,token,busy,setProvider,setLabel,setWebhookUrl,setToken,handleAddChannel}){return jsxs("form",{className:"nh-form",onSubmit:e=>{handleAddChannel(e)},children:[jsxs("div",{className:"nh-field nh-field-full",children:[jsx("span",{id:"nh-provider-label",children:"Provider"}),jsx("div",{className:"nh-provider-group",role:"radiogroup","aria-labelledby":"nh-provider-label",children:PROVIDERS.map((p,index)=>{let active=provider===p.id;return jsx("button",{type:"button",role:"radio","aria-checked":active,tabIndex:active?0:-1,className:`nh-provider-pill${active?" is-active":""}`,onClick:()=>setProvider(p.id),onKeyDown:event=>{let nextIndex=-1;if(event.key==="ArrowRight"||event.key==="ArrowDown"?nextIndex=(index+1)%PROVIDERS.length:event.key==="ArrowLeft"||event.key==="ArrowUp"?nextIndex=(index-1+PROVIDERS.length)%PROVIDERS.length:event.key==="Home"?nextIndex=0:event.key==="End"&&(nextIndex=PROVIDERS.length-1),nextIndex>=0){event.preventDefault();let next=PROVIDERS[nextIndex];next&&(setProvider(next.id),event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll('[role="radio"]')?.[nextIndex]?.focus())}},children:p.label},p.id)})})]}),jsxs("label",{className:"nh-field",children:[jsx("span",{children:"Label"}),jsx(HostInput,{type:"text",className:"nh-input",value:label,placeholder:"#dev-alerts","aria-label":"Channel label",onChange:e=>setLabel(e.target.value.slice(0,64))})]}),jsxs("label",{className:"nh-field nh-field-full",children:[jsx("span",{children:"Webhook URL (stored encrypted in host vault)"}),jsx(HostInput,{type:"password",className:"nh-input nh-mono",value:webhookUrl,placeholder:selectedProviderMeta.placeholder,"aria-label":"Webhook URL",onChange:e=>setWebhookUrl(e.target.value)})]}),jsxs("label",{className:"nh-field nh-field-full",children:[jsxs("span",{children:["Signing / Bearer Token (",selectedProviderMeta.tokenHint,")"]}),jsx(HostInput,{type:"password",className:"nh-input nh-mono",value:token,placeholder:"Leave blank if not required","aria-label":"Signing or Bearer token",onChange:e=>setToken(e.target.value)})]}),jsxs("div",{className:"nh-form-footer",children:[jsxs("span",{className:"nh-vault-note",children:[jsx(Lock,{size:11,"aria-hidden":"true"}),jsx("span",{children:"Raw secrets never leave the worker process."})]}),jsxs(HostButton,{type:"submit",variant:"default",size:"xs",disabled:busy,children:[jsx(Plus,{size:12,"aria-hidden":"true"}),jsx("span",{children:"Add Channel"})]})]})]})}import{jsx as jsx2}from"react/jsx-runtime";var registeredTooltip=null;function setPluginHostTooltip(sdk){registeredTooltip=sdk.ui.components.Tooltip}function clearPluginHostTooltip(){registeredTooltip=null}function HostTooltip(props){let Tooltip=registeredTooltip;return Tooltip?jsx2(Tooltip,{...props}):props.children}import{jsx as jsx3,jsxs as jsxs2}from"react/jsx-runtime";function DeliveryHistorySection({HostBadge,HostButton,history,loading,busy,testingId,hasEnabledChannels,refreshAll,handleTestChannel,handleClearHistory}){return jsxs2("section",{className:"nh-section",children:[jsxs2("div",{className:"nh-section-header",children:[jsxs2("div",{children:[jsx3("div",{className:"nh-section-title",children:"Delivery History"}),jsxs2("div",{className:"nh-section-meta",children:[history.length," recent notification",history.length===1?"":"s"]})]}),jsxs2("div",{className:"nh-actions",children:[jsxs2(HostButton,{type:"button",variant:"outline",size:"xs",disabled:loading||busy,title:"Refresh channels and delivery history",onClick:()=>{refreshAll()},children:[jsx3(RefreshCw,{size:12,className:loading?"nh-spin":void 0,"aria-hidden":"true"}),jsx3("span",{children:"Refresh"})]}),jsxs2(HostButton,{type:"button",variant:"outline",size:"xs",disabled:busy||!!testingId||!hasEnabledChannels,onClick:()=>{handleTestChannel("")},children:[jsx3(Send,{size:12,"aria-hidden":"true"}),jsx3("span",{children:testingId==="__all__"?"Sending...":"Test All"})]}),jsxs2(HostButton,{type:"button",variant:"outline",size:"xs",disabled:busy||history.length===0,onClick:()=>{handleClearHistory()},children:[jsx3(Trash,{size:12,"aria-hidden":"true"}),jsx3("span",{children:"Clear"})]})]})]}),history.length===0?jsx3("div",{className:"nh-empty",children:"No notifications delivered yet in this worker session."}):jsx3("div",{className:"nh-table-wrap",children:jsxs2("table",{className:"nh-table",children:[jsx3("thead",{children:jsxs2("tr",{children:[jsx3("th",{children:"Time"}),jsx3("th",{children:"Channel"}),jsx3("th",{children:"Trigger"}),jsx3("th",{children:"Status"}),jsx3("th",{className:"nh-col-right",children:"Latency"})]})}),jsx3("tbody",{children:history.map(item=>jsxs2("tr",{children:[jsx3("td",{className:"nh-mono nh-cell-time",children:formatTime(item.timestamp)}),jsxs2("td",{children:[jsx3("div",{className:"nh-cell-channel",children:item.channelLabel}),jsx3("div",{className:"nh-cell-provider",children:PROVIDER_LABELS[item.provider]||item.provider})]}),jsx3("td",{children:jsx3(HostBadge,{variant:"secondary",className:item.trigger==="run-completed"?"nh-badge nh-badge-trigger-run":"nh-badge",children:item.trigger})}),jsxs2("td",{children:[jsx3(HostTooltip,{content:item.error||item.summary||"",children:jsx3("span",{children:jsxs2(HostBadge,{variant:"outline",className:`nh-badge nh-mono ${item.ok?"nh-badge-success":"nh-badge-danger"}`,children:[item.ok?jsx3(CircleCheck,{size:10,"aria-hidden":"true"}):jsx3(CircleX,{size:10,"aria-hidden":"true"}),jsx3("span",{children:item.ok?`HTTP ${item.statusCode??200}`:item.statusCode?`HTTP ${item.statusCode}`:"ERROR"})]})})}),item.error&&jsx3(HostTooltip,{content:item.error,children:jsx3("div",{className:"nh-cell-error",children:item.error})})]}),jsxs2("td",{className:"nh-mono nh-col-right nh-cell-latency",children:[item.latencyMs," ms"]})]},item.id))})]})})]})}import{jsx as jsx4,jsxs as jsxs3}from"react/jsx-runtime";function NotifyConsoleSurface({projectId,refreshSeq:_refreshSeq,sdk,configClient,HostButton,HostBadge,HostInput,HostSwitch}){let sharedConfig=configClient.getSharedConfig(),{broadcastConfig,persistMetadata,hydrateConfig}=configClient,[cfg,setCfg]=useState(sharedConfig),[history,setHistory]=useState([]),[loading,setLoading]=useState(!0),[busy,setBusy]=useState(!1),[testingId,setTestingId]=useState(""),[error,setError]=useState(""),[provider,setProvider]=useState("slack"),[label,setLabel]=useState(""),[webhookUrl,setWebhookUrl]=useState(""),[token,setToken]=useState(""),refreshHistory=useCallback(async()=>{try{let res=await sdk.worker.call("history.list",{limit:50});setHistory(Array.isArray(res?.items)?res.items:[])}catch{setHistory([])}},[sdk.worker]),refreshAll=useCallback(async()=>{setLoading(!0);try{await hydrateConfig(projectId),await refreshHistory(),setError("")}catch(err){setError(toErrorMessage(err))}finally{setLoading(!1)}},[hydrateConfig,projectId,refreshHistory]);useEffect(()=>{let alive=!0,onUpdate=next=>{alive&&setCfg(next)},unsubStore=configClient.subscribe(onUpdate);refreshAll();let unsubEvent=null;return sdk.worker.onEvent(evt=>{!alive||evt?.event!=="notify.updated"||(sdk.worker.call("config.get",{}).then(next=>{alive&&broadcastConfig(next)}).catch(()=>{}),refreshHistory())}).then(fn=>{alive?unsubEvent=fn:fn?.()}).catch(()=>{}),()=>{alive=!1,unsubStore(),unsubEvent?.()}},[broadcastConfig,configClient,refreshAll,refreshHistory,sdk.worker]);let saveConfigPatch=async patch=>{setBusy(!0),setError("");try{let nextPayload={enabled:patch.enabled??cfg.enabled,onlyOnError:patch.onlyOnError??cfg.onlyOnError,channels:patch.channels??cfg.channels},saved=await sdk.worker.call("config.save",nextPayload);broadcastConfig(saved),await persistMetadata(projectId,saved)}catch(err){setError(toErrorMessage(err))}finally{setBusy(!1)}},handleAddChannel=async e=>{e.preventDefault();let trimmedUrl=webhookUrl.trim();if(!trimmedUrl){setError("Please enter a webhook URL.");return}setBusy(!0),setError("");try{let res=await sdk.worker.call("credentials.setChannel",{provider,label:label.trim()||`${PROVIDER_LABELS[provider]||provider} Webhook`,webhookUrl:trimmedUrl,token:token.trim()||void 0,enabled:!0});res?.config&&(broadcastConfig(res.config),await persistMetadata(projectId,res.config)),setLabel(""),setWebhookUrl(""),setToken(""),sdk.ui.toast({message:`Saved encrypted channel "${res?.channel?.label||label||provider}"`,tone:"success",durationMs:2400})}catch(err){setError(toErrorMessage(err))}finally{setBusy(!1)}},handleToggleChannel=async(channelId,nextEnabled)=>{let nextChannels=cfg.channels.map(ch=>ch.id===channelId?{...ch,enabled:nextEnabled}:ch);await saveConfigPatch({channels:nextChannels})},handleRemoveChannel=async channel=>{setBusy(!0),setError("");try{let res=await sdk.worker.call("credentials.removeChannel",{id:channel.id});res?.config&&(broadcastConfig(res.config),await persistMetadata(projectId,res.config)),sdk.ui.toast({message:`Removed channel "${channel.label}"`,tone:"info",durationMs:2e3})}catch(err){setError(toErrorMessage(err))}finally{setBusy(!1)}},handleTestChannel=async(channelId="")=>{setTestingId(channelId||"__all__"),setError("");try{let res=await sdk.worker.call("notify.sendTest",channelId?{channelId}:{});await refreshHistory();let okCount=Number(res?.delivered||0),failCount=Number(res?.failed||0);sdk.ui.toast({message:failCount===0?`Test notification delivered (${okCount})`:`Test finished: ${okCount} delivered, ${failCount} failed`,tone:failCount===0?"success":"error",durationMs:2600})}catch(err){setError(toErrorMessage(err))}finally{setTestingId("")}},handleClearHistory=async()=>{setBusy(!0);try{await sdk.worker.call("history.clear",{}),setHistory([])}catch(err){setError(toErrorMessage(err))}finally{setBusy(!1)}},selectedProviderMeta=PROVIDERS.find(p=>p.id===provider)??PROVIDERS[0],hasEnabledChannels=cfg.channels.some(c=>c.enabled);return jsxs3("div",{className:"nh-console",children:[jsxs3("header",{className:"nh-header",children:[jsxs3("div",{className:"nh-header-lead",children:[jsx4("div",{className:"nh-header-icon",children:jsx4(Bell,{size:16,"aria-hidden":"true"})}),jsxs3("div",{children:[jsx4("div",{className:"nh-title",children:"Notify Hub"}),jsx4("div",{className:"nh-subtitle",children:"Encrypted webhook delivery for Atelier run completions & slash commands"})]})]}),jsxs3(HostBadge,{variant:"outline",className:"nh-badge nh-badge-vault",children:[jsx4(Lock,{size:11,"aria-hidden":"true"}),jsx4("span",{children:"AES-256-GCM Host Vault"})]})]}),error&&jsxs3("div",{className:"nh-error",role:"alert",children:[jsx4(CircleExclamationPoint,{size:14,"aria-hidden":"true"}),jsx4("span",{children:error})]}),jsxs3("section",{className:"nh-section",children:[jsxs3("div",{className:"nh-section-header",children:[jsx4("div",{className:"nh-section-title",children:"Channels & Triggers"}),jsxs3("span",{className:"nh-section-meta",children:[cfg.channels.length," channel",cfg.channels.length===1?"":"s"," configured"]})]}),jsxs3("div",{className:"nh-triggers",children:[jsxs3("div",{className:"nh-toggle-row",children:[jsxs3("div",{className:"nh-toggle-text",children:[jsx4("div",{className:"nh-toggle-label",children:"Enable notifications"}),jsx4("div",{className:"nh-toggle-desc",children:"Dispatch webhook alerts when agent runs complete."})]}),jsx4(HostSwitch,{checked:cfg.enabled,disabled:busy,"aria-label":"Enable notifications",onCheckedChange:val=>{saveConfigPatch({enabled:val})}})]}),jsxs3("div",{className:"nh-toggle-row",children:[jsxs3("div",{className:"nh-toggle-text",children:[jsx4("div",{className:"nh-toggle-label",children:"Only notify on failed runs"}),jsx4("div",{className:"nh-toggle-desc",children:"Skip notifications for successful completions and alert only on errors or timeouts."})]}),jsx4(HostSwitch,{checked:cfg.onlyOnError,disabled:busy||!cfg.enabled,"aria-label":"Only notify on failed runs",onCheckedChange:val=>{saveConfigPatch({onlyOnError:val})}})]})]}),jsx4(AddChannelForm,{HostButton,HostInput,provider,selectedProviderMeta,label,webhookUrl,token,busy,setProvider,setLabel,setWebhookUrl,setToken,handleAddChannel}),loading&&cfg.channels.length===0?jsx4("div",{className:"nh-empty",children:"Loading channels..."}):cfg.channels.length===0?jsx4("div",{className:"nh-empty",children:"No webhook channels configured yet. Add a channel above or test with /notify-test."}):jsx4("div",{className:"nh-channel-list",children:cfg.channels.map(ch=>jsxs3("div",{className:"nh-channel-row",children:[jsxs3("div",{className:"nh-channel-info",children:[jsxs3("div",{className:"nh-channel-heading",children:[jsx4("span",{className:"nh-channel-name",children:ch.label}),jsx4(HostBadge,{variant:"secondary",className:"nh-badge",children:PROVIDER_LABELS[ch.provider]||ch.provider}),ch.configured!==!1?jsxs3(HostBadge,{variant:"outline",className:"nh-badge nh-badge-success",children:[jsx4(CircleCheck,{size:10,"aria-hidden":"true"}),jsx4("span",{children:"Encrypted"})]}):jsxs3(HostBadge,{variant:"outline",className:"nh-badge nh-badge-danger",children:[jsx4(CircleX,{size:10,"aria-hidden":"true"}),jsx4("span",{children:"Missing Secret"})]})]}),jsxs3("div",{className:"nh-channel-url nh-mono",children:[jsx4(Lock,{size:11,"aria-hidden":"true"}),jsxs3("span",{children:[ch.maskedUrl||"https://\u2022\u2022\u2022",ch.hasToken?" \xB7 token set":""]})]})]}),jsxs3("div",{className:"nh-actions",children:[jsx4(HostSwitch,{checked:ch.enabled,disabled:busy,"aria-label":ch.enabled?`Disable ${ch.label}`:`Enable ${ch.label}`,onCheckedChange:val=>{handleToggleChannel(ch.id,val)}}),jsxs3(HostButton,{type:"button",variant:"outline",size:"xs",disabled:busy||!!testingId||ch.configured===!1,onClick:()=>{handleTestChannel(ch.id)},children:[jsx4(Send,{size:12,"aria-hidden":"true"}),jsx4("span",{children:testingId===ch.id?"Sending...":"Test"})]}),jsxs3(HostButton,{type:"button",variant:"outline",size:"xs",className:"nh-btn-danger-ghost",disabled:busy,title:"Remove channel and delete encrypted secret",onClick:()=>{handleRemoveChannel(ch)},children:[jsx4(Trash,{size:12,"aria-hidden":"true"}),jsx4("span",{children:"Remove"})]})]})]},ch.id))})]}),jsx4(DeliveryHistorySection,{HostBadge,HostButton,history,loading,busy,testingId,hasEnabledChannels,refreshAll,handleTestChannel,handleClearHistory})]})}import{useEffect as useEffect2,useState as useState2}from"react";import{jsx as jsx5,jsxs as jsxs4}from"react/jsx-runtime";function NotifyStatusItem({projectId,sdk,configClient,onOpenConsole}){let[cfg,setCfg]=useState2(()=>configClient.getSharedConfig());useEffect2(()=>{let alive=!0,unsubStore=configClient.subscribe(next=>{alive&&setCfg(next)});configClient.hydrateConfig(projectId);let unsubEvent=null;return sdk.worker.onEvent(evt=>{!alive||evt?.event!=="notify.updated"||sdk.worker.call("config.get",{}).then(next=>{alive&&configClient.broadcastConfig(next)}).catch(()=>{})}).then(fn=>{alive?unsubEvent=fn:fn?.()}).catch(()=>{}),()=>{alive=!1,unsubStore(),unsubEvent?.()}},[projectId,sdk,configClient]);let activeCount=cfg.channels.filter(c=>c.enabled&&c.configured!==!1).length,isOn=cfg.enabled,dotState=isOn?activeCount>0?"active":"idle":"off";return jsx5(HostTooltip,{content:"Open Notify Hub \u2014 Configure Webhooks & Notifications",children:jsxs4("button",{type:"button",className:"nh-status-btn",onClick:onOpenConsole,children:[isOn&&activeCount>0?jsx5(BellRing,{size:12,"aria-hidden":"true"}):jsx5(Bell,{size:12,"aria-hidden":"true"}),jsx5("span",{className:"nh-status-dot","data-state":dotState}),jsx5("span",{className:"nh-status-label","data-muted":!isOn,children:isOn?`Notify: On (${activeCount})`:"Notify: Off"})]})})}var styles_default=`[data-plugin-id='community.notify-hub'] {
  --nh-radius: var(--radius-sm, 6px);
  --nh-bg: var(--ui-background);
  --nh-fg: var(--ui-foreground);
  --nh-card: var(--ui-card);
  --nh-sidebar: var(--ui-sidebar);
  --nh-muted: var(--ui-muted);
  --nh-muted-fg: var(--ui-muted-foreground);
  --nh-accent: var(--ui-accent);
  --nh-selected: var(--ui-selected);
  --nh-primary: var(--ui-primary);
  --nh-primary-fg: var(--ui-primary-foreground);
  --nh-border: var(--ui-border);
  --nh-success: var(--ui-success);
  --nh-warning: var(--ui-warning);
  --nh-danger: var(--ui-destructive);
  --nh-info: var(--ui-info);
  color: var(--nh-fg);
  font-family: var(--font-body, system-ui, -apple-system, sans-serif);
}

[data-plugin-id='community.notify-hub'] .nh-mono {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
}

/* \u2500\u2500 Status Bar Indicator \u2500\u2500 */
[data-plugin-id='community.notify-hub'] .nh-status-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  border-radius: 5px;
  padding: 2px 6px;
  font-size: 11px;
  line-height: 1.35;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.notify-hub'] .nh-status-btn:hover {
  background: var(--nh-accent);
}

[data-plugin-id='community.notify-hub'] .nh-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

[data-plugin-id='community.notify-hub'] .nh-status-dot[data-state='active'] {
  background: var(--nh-success);
}

[data-plugin-id='community.notify-hub'] .nh-status-dot[data-state='idle'] {
  background: var(--nh-warning);
}

[data-plugin-id='community.notify-hub'] .nh-status-dot[data-state='off'] {
  background: var(--nh-muted-fg);
}

[data-plugin-id='community.notify-hub'] .nh-status-label {
  font-weight: 500;
}

[data-plugin-id='community.notify-hub'] .nh-status-label[data-muted='true'] {
  color: var(--nh-muted-fg);
}

/* \u2500\u2500 Console Layout \u2500\u2500 */
[data-plugin-id='community.notify-hub'] .nh-console {
  height: 100%;
  overflow: auto;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 920px;
  margin: 0 auto;
  box-sizing: border-box;
}

[data-plugin-id='community.notify-hub'] .nh-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

[data-plugin-id='community.notify-hub'] .nh-header-lead {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

[data-plugin-id='community.notify-hub'] .nh-header-icon {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--nh-selected);
  color: var(--nh-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

[data-plugin-id='community.notify-hub'] .nh-title {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.25;
}

[data-plugin-id='community.notify-hub'] .nh-subtitle {
  font-size: 12px;
  color: var(--nh-muted-fg);
}

/* \u2500\u2500 Error Banner \u2500\u2500 */
[data-plugin-id='community.notify-hub'] .nh-error {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
  color: var(--nh-danger);
  background: color-mix(in srgb, var(--nh-danger) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--nh-danger) 28%, transparent);
}

/* \u2500\u2500 Section Cards \u2500\u2500 */
[data-plugin-id='community.notify-hub'] .nh-section {
  border: 1px solid var(--nh-border);
  border-radius: 10px;
  background: var(--nh-card);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

[data-plugin-id='community.notify-hub'] .nh-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id='community.notify-hub'] .nh-section-title {
  font-size: 13px;
  font-weight: 600;
}

[data-plugin-id='community.notify-hub'] .nh-section-meta {
  font-size: 11px;
  color: var(--nh-muted-fg);
}

[data-plugin-id='community.notify-hub'] .nh-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* \u2500\u2500 Trigger Toggles Box \u2500\u2500 */
[data-plugin-id='community.notify-hub'] .nh-triggers {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--nh-muted);
  border: 1px solid var(--nh-border);
}

[data-plugin-id='community.notify-hub'] .nh-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

[data-plugin-id='community.notify-hub'] .nh-toggle-text {
  min-width: 0;
}

[data-plugin-id='community.notify-hub'] .nh-toggle-label {
  font-size: 12px;
  font-weight: 500;
}

[data-plugin-id='community.notify-hub'] .nh-toggle-desc {
  font-size: 11px;
  color: var(--nh-muted-fg);
  margin-top: 1px;
}

/* \u2500\u2500 Add Channel Form \u2500\u2500 */
[data-plugin-id='community.notify-hub'] .nh-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 8px;
  padding: 12px;
  border-radius: 8px;
  border: 1px dashed var(--nh-border);
  background: var(--nh-bg);
}

[data-plugin-id='community.notify-hub'] .nh-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
  color: var(--nh-muted-fg);
}

[data-plugin-id='community.notify-hub'] .nh-field-full {
  grid-column: 1 / -1;
}

[data-plugin-id='community.notify-hub'] .nh-provider-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

[data-plugin-id='community.notify-hub'] .nh-provider-pill {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--nh-radius);
  border: 1px solid var(--nh-border);
  background: var(--nh-card);
  color: var(--nh-fg);
  font-size: 12px;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.notify-hub'] .nh-provider-pill:hover {
  background: var(--nh-accent);
}

[data-plugin-id='community.notify-hub'] .nh-provider-pill.is-active {
  background: var(--nh-primary);
  color: var(--nh-primary-fg);
  border-color: var(--nh-primary);
}

[data-plugin-id='community.notify-hub'] .nh-provider-pill:focus-visible {
  outline: 2px solid var(--nh-primary);
  outline-offset: 2px;
}

[data-plugin-id='community.notify-hub'] .nh-input {
  height: 30px;
  font-size: 12px;
}

[data-plugin-id='community.notify-hub'] .nh-form-footer {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 2px;
  flex-wrap: wrap;
}

[data-plugin-id='community.notify-hub'] .nh-vault-note {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--nh-muted-fg);
}

/* \u2500\u2500 Channel Rows \u2500\u2500 */
[data-plugin-id='community.notify-hub'] .nh-empty {
  font-size: 12px;
  color: var(--nh-muted-fg);
  padding: 8px 4px;
}

[data-plugin-id='community.notify-hub'] .nh-channel-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

[data-plugin-id='community.notify-hub'] .nh-channel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 8px;
  border: 1px solid var(--nh-border);
  background: var(--nh-bg);
  flex-wrap: wrap;
}

[data-plugin-id='community.notify-hub'] .nh-channel-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 240px;
}

[data-plugin-id='community.notify-hub'] .nh-channel-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

[data-plugin-id='community.notify-hub'] .nh-channel-name {
  font-size: 12px;
  font-weight: 600;
}

[data-plugin-id='community.notify-hub'] .nh-channel-url {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--nh-muted-fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* \u2500\u2500 Semantic Badges \u2500\u2500 */
[data-plugin-id='community.notify-hub'] .nh-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  line-height: 1.25;
  white-space: nowrap;
}

[data-plugin-id='community.notify-hub'] .nh-badge-success {
  background: color-mix(in srgb, var(--nh-success) 14%, transparent);
  color: var(--nh-success);
  border-color: color-mix(in srgb, var(--nh-success) 26%, transparent);
}

[data-plugin-id='community.notify-hub'] .nh-badge-danger {
  background: color-mix(in srgb, var(--nh-danger) 14%, transparent);
  color: var(--nh-danger);
  border-color: color-mix(in srgb, var(--nh-danger) 26%, transparent);
}

[data-plugin-id='community.notify-hub'] .nh-badge-trigger-run {
  background: var(--nh-selected);
  color: var(--nh-primary);
  border-color: transparent;
}

[data-plugin-id='community.notify-hub'] .nh-badge-vault {
  background: var(--nh-muted);
  color: var(--nh-muted-fg);
  border-color: var(--nh-border);
}

[data-plugin-id='community.notify-hub'] .nh-btn-danger-ghost {
  color: var(--nh-danger);
  border-color: color-mix(in srgb, var(--nh-danger) 28%, transparent);
}

[data-plugin-id='community.notify-hub'] .nh-btn-danger-ghost:hover:not(:disabled) {
  background: color-mix(in srgb, var(--nh-danger) 10%, transparent);
  color: var(--nh-danger);
}

/* \u2500\u2500 Delivery History Table \u2500\u2500 */
[data-plugin-id='community.notify-hub'] .nh-table-wrap {
  overflow-x: auto;
}

[data-plugin-id='community.notify-hub'] .nh-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

[data-plugin-id='community.notify-hub'] .nh-table th {
  text-align: left;
  font-size: 11px;
  font-weight: 500;
  color: var(--nh-muted-fg);
  padding: 6px 8px;
  border-bottom: 1px solid var(--nh-border);
  white-space: nowrap;
}

[data-plugin-id='community.notify-hub'] .nh-table td {
  padding: 7px 8px;
  border-bottom: 1px solid color-mix(in srgb, var(--nh-border) 60%, transparent);
  vertical-align: middle;
}

[data-plugin-id='community.notify-hub'] .nh-table tr:last-child td {
  border-bottom: none;
}

[data-plugin-id='community.notify-hub'] .nh-col-right {
  text-align: right;
}

[data-plugin-id='community.notify-hub'] .nh-cell-time,
[data-plugin-id='community.notify-hub'] .nh-cell-latency {
  font-size: 11px;
  color: var(--nh-muted-fg);
  white-space: nowrap;
}

[data-plugin-id='community.notify-hub'] .nh-cell-channel {
  font-weight: 500;
}

[data-plugin-id='community.notify-hub'] .nh-cell-provider {
  font-size: 11px;
  color: var(--nh-muted-fg);
}

[data-plugin-id='community.notify-hub'] .nh-cell-error {
  font-size: 11px;
  color: var(--nh-danger);
  margin-top: 2px;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.notify-hub'] .nh-spin {
  animation: nh-spin 900ms linear infinite;
}

@keyframes nh-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
`;import{jsx as jsx6}from"react/jsx-runtime";function injectStyles(){if(typeof document>"u")return()=>{};let attr="data-atelier-plugin",selector=`style[${attr}="${PLUGIN_ID}"]`,el=document.head.querySelector(selector);return el||(el=document.createElement("style"),el.setAttribute(attr,PLUGIN_ID),el.textContent=styles_default,document.head.appendChild(el)),()=>{let existing=document.head.querySelector(selector);existing&&existing.remove()}}var cleanupStyles=null;function activate(sdk){setPluginHostTooltip(sdk),cleanupStyles=injectStyles();let HostButton=sdk.ui.components.Button,HostBadge=sdk.ui.components.Badge,HostInput=sdk.ui.components.Input,HostSwitch=sdk.ui.components.Switch,configClient=createNotifyConfigClient(sdk),openConsoleSurface=()=>{sdk.ui.openSurface({surfaceId:"notify-console",resourceKey:"notify-console",title:"Notify Hub"})};sdk.ui.registerSlot({id:"notify-status",slot:"status-bar",order:40,render:props=>jsx6(NotifyStatusItem,{...props,sdk,configClient,onOpenConsole:openConsoleSurface})}),sdk.ui.registerSurface({id:"notify-console",title:"Notify Hub",singleton:!0,render:props=>jsx6(NotifyConsoleSurface,{...props,sdk,configClient,HostButton,HostBadge,HostInput,HostSwitch})}),sdk.ui.registerCommand({id:"open-hub",title:"Notify Hub: Configure Webhooks & Notifications",titleZh:"\u901A\u77E5\u4E2D\u5FC3\uFF1A\u914D\u7F6E Webhook \u4E0E\u901A\u77E5",description:"Manage Feishu, DingTalk, Slack, and custom webhooks",descriptionZh:"\u7BA1\u7406\u98DE\u4E66\u3001\u9489\u9489\u3001Slack \u4E0E\u81EA\u5B9A\u4E49 Webhook \u901A\u77E5",run:()=>openConsoleSurface()})}function deactivate(){clearPluginHostTooltip(),cleanupStyles?.(),cleanupStyles=null}export{activate,deactivate};
