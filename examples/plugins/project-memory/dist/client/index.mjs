// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.
import{useCallback as useCallback2,useEffect as useEffect2,useMemo as useMemo3,useState as useState2}from"react";import{forwardRef as forwardRef2,createElement as createElement3}from"react";var toKebabCase=string=>string?.replace(/([a-z0-9])([A-Z])/g,"$1-$2").toLowerCase();function toLucideIconData(iconName,iconNode,aliases=[]){if(iconNode==null)throw new Error("[lucide]: iconNode is required when icon name is used");return{name:toKebabCase(iconName),size:24,node:iconNode,...aliases.length>0?{aliases}:{}}}var toCamelCase=string=>{let out="",upperNext=!1;for(let ch of string){if(ch==="-"||ch==="_"||ch<=" "){upperNext=out.length>0;continue}out.length===0?out+=ch.toLowerCase():out+=upperNext?ch.toUpperCase():ch,upperNext=!1}return out};var toPascalCase=string=>{let camelCase=toCamelCase(string);return camelCase.charAt(0).toUpperCase()+camelCase.slice(1)};import{forwardRef,createElement as createElement2}from"react";var mergeClasses=(...classes)=>{let tokens=new Set;for(let cls of classes)if(typeof cls=="string")for(let token of cls.split(/\s+/))token&&tokens.add(token);return[...tokens].join(" ")};var defaultAttributes={xmlns:"http://www.w3.org/2000/svg",width:24,height:24,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"};function isDefined(value){return value!=null}function buildLucideIconNode(icon,params={}){let attributeNames=params.attributeNames??{},getAttributeName=attributeName=>attributeNames[attributeName]??attributeName,viewBoxWidth=icon.size??icon.width??defaultAttributes.width,viewBoxHeight=icon.size??icon.height??defaultAttributes.height,aliasClassNames=icon.aliases?.filter(alias=>typeof alias=="string"&&alias.trim()!=="").map(alias=>`lucide-${alias}`)??[],iconClassNames=[...icon.name?[`lucide-${icon.name}`]:[],...aliasClassNames],classNamesFromClassName=params.className?.split(" ").filter(Boolean)??[],className=params.includeDefaultClasses===!1?mergeClasses(...classNamesFromClassName):mergeClasses("lucide",...iconClassNames,...classNamesFromClassName),calculatedStrokeWidth=params.absoluteStrokeWidth?Number(params.strokeWidth??defaultAttributes["stroke-width"])*Number(icon.size??icon.width??defaultAttributes.width)/Number(params.size??params.width??defaultAttributes.width):params.strokeWidth??defaultAttributes["stroke-width"];return["svg",{...Object.entries(defaultAttributes).reduce((attrs,[attrName,value])=>(attrs[getAttributeName(attrName)]=value,attrs),{}),..."color"in params&&params.color&&{[getAttributeName("stroke")]:params.color},..."size"in params&&isDefined(params.size)&&{[getAttributeName("width")]:params.size,[getAttributeName("height")]:params.size},..."width"in params&&isDefined(params.width)&&{[getAttributeName("width")]:params.width},..."height"in params&&isDefined(params.height)&&{[getAttributeName("height")]:params.height},[getAttributeName("stroke-width")]:calculatedStrokeWidth,...className&&{[getAttributeName("class")]:className},[getAttributeName("viewBox")]:`0 0 ${viewBoxWidth} ${viewBoxHeight}`,...params.hasA11yProp===!1?{[getAttributeName("aria-hidden")]:"true"}:{},..."attributes"in params&&params.attributes},icon.node.map(child=>{let[name,attrs,children]=child,nextAttrs=params.nonScalingStroke?{[getAttributeName("vector-effect")]:"non-scaling-stroke",...attrs}:attrs;return children?[name,nextAttrs,children]:[name,nextAttrs]})]}function buildLucideIconForReact(icon,params={}){return buildLucideIconNode(icon,{...params,attributeNames:{...params.attributeNames,class:"className","stroke-width":"strokeWidth","stroke-linecap":"strokeLinecap","stroke-linejoin":"strokeLinejoin","vector-effect":"vectorEffect"}})}var hasA11yProp=props=>{if(props==null||typeof props!="object")return!1;for(let prop in props)if(Object.prototype.hasOwnProperty.call(props,prop)&&(prop.startsWith("aria-")||prop==="role"||prop==="title")&&props[prop]!=null)return!0;return!1};import{createContext,useContext,useMemo,createElement}from"react";var LucideContext=createContext({});var useLucideContext=()=>useContext(LucideContext);var Icon=forwardRef(({color,size,width,height,strokeWidth,absoluteStrokeWidth,nonScalingStroke,className="",children,iconNode=[],icon={node:iconNode,aliases:[],size:24},...rest},ref)=>{let{size:contextSize=24,strokeWidth:contextStrokeWidth=2,absoluteStrokeWidth:contextAbsoluteStrokeWidth=!1,nonScalingStroke:contextNonScalingStroke=!1,color:contextColor="currentColor",className:contextClass=""}=useLucideContext()??{},hasAccessibleProp=!!children||hasA11yProp(rest),[name,svgAttributes,builtIconNode=[]]=buildLucideIconForReact(icon,{color:color??contextColor,width:width??size??contextSize,height:height??size??contextSize,strokeWidth:strokeWidth??contextStrokeWidth,absoluteStrokeWidth:absoluteStrokeWidth??contextAbsoluteStrokeWidth,nonScalingStroke:nonScalingStroke??contextNonScalingStroke,className:mergeClasses(contextClass,className),hasA11yProp:hasAccessibleProp,attributes:rest});return createElement2(name,{ref,...svgAttributes},[...builtIconNode.map(([tag,attrs])=>createElement2(tag,attrs)),...Array.isArray(children)?children:[children]])});function createLucideIcon(iconDataOrName,iconNode=[],aliases=[]){let iconData=typeof iconDataOrName=="string"?toLucideIconData(iconDataOrName,iconNode,aliases):iconDataOrName,Component=forwardRef2(({className,...props},ref)=>createElement3(Icon,{ref,icon:iconData,className,...props}));return iconData.name&&(Component.displayName=toPascalCase(iconData.name)),Component}var __iconData={name:"arrow-right",size:24,node:[["path",{d:"M5 12h14",key:"1ays0h"}],["path",{d:"m12 5 7 7-7 7",key:"xquz4c"}]]};__iconData.node;var ArrowRight=createLucideIcon(__iconData);var __iconData2={name:"book-open",size:24,node:[["path",{d:"M12 5v16",key:"1f6ucr"}],["path",{d:"M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z",key:"1fyvmf"}]]};__iconData2.node;var BookOpen=createLucideIcon(__iconData2);var __iconData3={name:"brain",size:24,node:[["path",{d:"M12 18V5",key:"adv99a"}],["path",{d:"M15 13a4.17 4.17 0 01-3-4 4.17 4.17 0 01-3 4",key:"5nuw1p"}],["path",{d:"M17.707 6.294A3 3 0 1012 5a3 3 0 10-5.707 1.294",key:"18ldcf"}],["path",{d:"M17.996 5.125a4 4 0 012.526 5.77",key:"1sdu8q"}],["path",{d:"M18 18a4 4 0 002-7.465",key:"7xqqvr"}],["path",{d:"M19.967 17.482a4 4 0 11-7.967.517 4 4 0 11-7.967-.517",key:"t46ysz"}],["path",{d:"M6 18a4 4 0 01-2-7.465",key:"1y2m15"}],["path",{d:"M6.004 5.125a4 4 0 00-2.526 5.77",key:"3cw1ss"}]]};__iconData3.node;var Brain=createLucideIcon(__iconData3);var __iconData4={name:"circle-exclamation-point",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["line",{x1:"12",x2:"12",y1:"8",y2:"12",key:"1pkeuh"}],["line",{x1:"12",x2:"12.01",y1:"16",y2:"16",key:"4dfq90"}]],aliases:["alert-circle","circle-alert"]};__iconData4.node;var CircleExclamationPoint=createLucideIcon(__iconData4);var __iconData5={name:"download",size:24,node:[["path",{d:"M12 15V3",key:"m9g1x1"}],["path",{d:"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",key:"ih7n3h"}],["path",{d:"m7 10 5 5 5-5",key:"brsn70"}]]};__iconData5.node;var Download=createLucideIcon(__iconData5);var __iconData6={name:"pencil",size:24,node:[["path",{d:"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",key:"1a8usu"}],["path",{d:"m15 5 4 4",key:"1mk7zo"}]]};__iconData6.node;var Pencil=createLucideIcon(__iconData6);var __iconData7={name:"pin",size:24,node:[["path",{d:"M12 17v5",key:"bb1du9"}],["path",{d:"M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",key:"1nkz8b"}]]};__iconData7.node;var Pin=createLucideIcon(__iconData7);var __iconData8={name:"plus",size:24,node:[["path",{d:"M5 12h14",key:"1ays0h"}],["path",{d:"M12 5v14",key:"s699le"}]]};__iconData8.node;var Plus=createLucideIcon(__iconData8);var __iconData9={name:"power",size:24,node:[["path",{d:"M12 2v10",key:"mnfbl"}],["path",{d:"M18.4 6.6a9 9 0 1 1-12.77.04",key:"obofu9"}]]};__iconData9.node;var Power=createLucideIcon(__iconData9);var __iconData10={name:"refresh-cw",size:24,node:[["path",{d:"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",key:"v9h5vc"}],["path",{d:"M21 3v5h-5",key:"1q7to0"}],["path",{d:"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",key:"3uifl3"}],["path",{d:"M8 16H3v5",key:"1cv678"}]]};__iconData10.node;var RefreshCw=createLucideIcon(__iconData10);var __iconData11={name:"search",size:24,node:[["path",{d:"m21 21-4.34-4.34",key:"14j7rj"}],["circle",{cx:"11",cy:"11",r:"8",key:"4ej97u"}]]};__iconData11.node;var Search=createLucideIcon(__iconData11);var __iconData12={name:"trash",size:24,node:[["path",{d:"M10 11v6",key:"nco0om"}],["path",{d:"M14 11v6",key:"outv1u"}],["path",{d:"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",key:"miytrc"}],["path",{d:"M3 6h18",key:"d0wm0j"}],["path",{d:"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",key:"e791ji"}]],aliases:["trash-2"]};__iconData12.node;var Trash=createLucideIcon(__iconData12);var __iconData13={name:"x",size:24,node:[["path",{d:"M18 6 6 18",key:"1bl5f8"}],["path",{d:"m6 6 12 12",key:"d8bk6v"}]]};__iconData13.node;var X=createLucideIcon(__iconData13);import{useCallback,useEffect,useMemo as useMemo2,useState}from"react";var PLUGIN_ID="community.project-memory",CATEGORIES=[{id:"all",label:"All"},{id:"rule",label:"Rule"},{id:"adr",label:"ADR"},{id:"pitfall",label:"Pitfall"},{id:"command",label:"Command"},{id:"note",label:"Note"}],FORM_CATEGORIES=[{id:"rule",label:"Rule"},{id:"adr",label:"ADR"},{id:"pitfall",label:"Pitfall"},{id:"command",label:"Command"},{id:"note",label:"Note"}],CATEGORY_LABELS={rule:"Rule",adr:"ADR",pitfall:"Pitfall",command:"Command",note:"Note"};function formatShortDate(iso){if(!iso)return"";let date=new Date(iso);return Number.isNaN(date.getTime())?"":date.toLocaleDateString(void 0,{month:"short",day:"numeric"})}import{jsx}from"react/jsx-runtime";function CategoryBadge({category,Badge}){let safeCategory=category in CATEGORY_LABELS?category:"note";return jsx(Badge,{variant:"outline",className:`pm-cat-badge pm-cat-${safeCategory}`,children:CATEGORY_LABELS[safeCategory]})}import{jsx as jsx2}from"react/jsx-runtime";var registeredTooltip=null;function setPluginHostTooltip(sdk){registeredTooltip=sdk.ui.components.Tooltip}function clearPluginHostTooltip(){registeredTooltip=null}function HostTooltip(props){let Tooltip=registeredTooltip;return Tooltip?jsx2(Tooltip,{...props}):props.children}import{Fragment,jsx as jsx3,jsxs}from"react/jsx-runtime";function MemoryCardList({filteredItems,totalItemsCount,formOpen,ui,onOpenNewForm,onTogglePin,onEdit,onDelete}){let{Badge,Button}=ui,state={items:{length:totalItemsCount}},openNewForm=onOpenNewForm,handleTogglePin=onTogglePin,openEditForm=onEdit,handleDelete=onDelete;return jsx3(Fragment,{children:filteredItems.length===0?jsxs("div",{className:"pm-empty-state",children:[jsx3(BookOpen,{size:22,"aria-hidden":"true"}),jsx3("div",{children:state.items.length===0?"No project memories yet. Add rules, ADRs, pitfalls, or commands\u2014or use /remember in chat.":"No memories match the current filter."}),state.items.length===0&&!formOpen&&jsxs(Button,{type:"button",variant:"default",size:"sm",className:"pm-btn-sm",onClick:openNewForm,children:[jsx3(Plus,{size:12,"aria-hidden":"true"}),jsx3("span",{children:"Create First Memory"})]})]}):filteredItems.map(item=>jsxs("article",{className:"pm-card","data-pinned":item.pinned?"true":"false",children:[jsxs("div",{className:"pm-card-top",children:[jsxs("div",{className:"pm-card-heading",children:[jsx3(CategoryBadge,{category:item.category,Badge}),jsx3("span",{className:"pm-card-title",children:item.title}),item.pinned&&jsx3(HostTooltip,{content:"Pinned for automatic prompt injection",children:jsxs("span",{className:"pm-pinned-pill",children:[jsx3(Pin,{size:11,"aria-hidden":"true"}),jsx3("span",{children:"Pinned"})]})})]}),jsxs("div",{className:"pm-card-actions",children:[jsx3(HostTooltip,{content:item.pinned?"Unpin memory":"Pin memory",children:jsx3("button",{type:"button",className:"pm-icon-btn","aria-label":item.pinned?"Unpin memory":"Pin memory",onClick:()=>{handleTogglePin(item)},children:jsx3(Pin,{size:13,className:item.pinned?"pm-icon-active":void 0,"aria-hidden":"true"})})}),jsx3(HostTooltip,{content:"Edit memory",children:jsx3("button",{type:"button",className:"pm-icon-btn","aria-label":"Edit memory",onClick:()=>openEditForm(item),children:jsx3(Pencil,{size:13,"aria-hidden":"true"})})}),jsx3(HostTooltip,{content:"Delete memory",children:jsx3("button",{type:"button",className:"pm-icon-btn pm-icon-btn-danger","aria-label":"Delete memory",onClick:()=>{handleDelete(item)},children:jsx3(Trash,{size:13,"aria-hidden":"true"})})})]})]}),item.category==="command"?jsx3("pre",{className:"pm-code-block",children:item.content}):jsx3("div",{className:"pm-card-content",children:item.content}),jsxs("div",{className:"pm-card-footer",children:[jsx3("div",{className:"pm-tags-row",children:item.tags.map(tag=>jsxs(Badge,{variant:"secondary",className:"pm-tag",children:["#",tag]},tag))}),jsx3("span",{className:"pm-updated-at",children:formatShortDate(item.updatedAt)})]})]},item.id))})}import{jsx as jsx4,jsxs as jsxs2}from"react/jsx-runtime";function MemoryForm({editingId,title,category,content,tagsInput,pinned,saving,ui,setTitle,setCategory,setContent,setTagsInput,setPinned,onClose,onSubmit}){let{Button,Input,Checkbox,Textarea}=ui,handleSubmit=onSubmit,setFormOpen=_open=>onClose(),resetForm=()=>{};return jsxs2("form",{className:"pm-card pm-form-card",onSubmit:e=>{handleSubmit(e)},children:[jsxs2("div",{className:"pm-form-header",children:[jsx4("span",{className:"pm-form-heading",children:editingId?"Edit Memory":"New Project Memory"}),jsx4(HostTooltip,{content:"Close form",children:jsx4("button",{type:"button",className:"pm-icon-btn",onClick:()=>{setFormOpen(!1),resetForm()},"aria-label":"Close form",children:jsx4(X,{size:13,"aria-hidden":"true"})})})]}),jsxs2("div",{className:"pm-form-row",children:[jsx4(Input,{type:"text",className:"pm-form-title-input",value:title,"aria-label":"Memory title",onChange:e=>setTitle(e.target.value),placeholder:'Title (e.g. "ESM Relative Imports" or "ADR-04: Auth Tokens")'}),jsx4("div",{className:"pm-tabs",role:"radiogroup","aria-label":"Memory category",children:FORM_CATEGORIES.map(cat=>jsx4("button",{type:"button",role:"radio","aria-checked":category===cat.id,className:"pm-tab-btn","data-active":category===cat.id?"true":"false",onClick:()=>setCategory(cat.id),children:cat.label},cat.id))})]}),jsx4(Textarea,{className:"pm-textarea",value:content,"aria-label":"Memory content",onChange:e=>setContent(e.target.value),placeholder:category==="command"?"Enter shell command and brief explanation...":"Write the durable rule, decision, pitfall, or note..."}),jsxs2("div",{className:"pm-form-footer",children:[jsxs2("div",{className:"pm-form-meta-inputs",children:[jsx4(Input,{type:"text",className:"pm-tags-input",value:tagsInput,"aria-label":"Memory tags",onChange:e=>setTagsInput(e.target.value),placeholder:"Tags (comma-separated)"}),jsxs2("label",{className:"pm-checkbox-label",children:[jsx4(Checkbox,{checked:pinned,onCheckedChange:setPinned}),jsx4("span",{children:"Pin for auto-inject"})]})]}),jsxs2("div",{className:"pm-form-actions",children:[jsx4(Button,{type:"button",variant:"outline",size:"sm",className:"pm-btn-sm",onClick:()=>{setFormOpen(!1),resetForm()},children:"Cancel"}),jsx4(Button,{type:"submit",variant:"default",size:"sm",className:"pm-btn-sm",disabled:saving,children:saving?"Saving...":editingId?"Save Changes":"Save Memory"})]})]})]})}import{jsx as jsx5,jsxs as jsxs3}from"react/jsx-runtime";function MemoryStudioSurface({projectId,params,refreshSeq,sdk,ui,state,onRefresh,onToggleAutoInject,onSaveMemory,onDeleteMemory}){let{Button,Input,Switch}=ui,[search,setSearch]=useState(""),[activeCategory,setActiveCategory]=useState("all"),[exporting,setExporting]=useState(!1),[refreshing,setRefreshing]=useState(!1),[formOpen,setFormOpen]=useState(()=>!!params?.compose),[editingId,setEditingId]=useState(null),[title,setTitle]=useState(""),[content,setContent]=useState(""),[category,setCategory]=useState("rule"),[pinned,setPinned]=useState(!0),[tagsInput,setTagsInput]=useState(""),[saving,setSaving]=useState(!1),resetForm=useCallback(()=>{setEditingId(null),setTitle(""),setContent(""),setCategory("rule"),setPinned(!0),setTagsInput("")},[]),openNewForm=useCallback(()=>{resetForm(),setFormOpen(!0)},[resetForm]),openEditForm=useCallback(item=>{setEditingId(item.id),setTitle(item.title||""),setContent(item.content||""),setCategory(item.category||"note"),setPinned(!!item.pinned),setTagsInput(Array.isArray(item.tags)?item.tags.join(", "):""),setFormOpen(!0)},[]);useEffect(()=>{if(params?.compose)openNewForm();else if(typeof params?.editId=="string"&&state.items.length>0){let target=state.items.find(item=>item.id===params.editId);target&&openEditForm(target)}},[params?.compose,params?.editId,state.items,openNewForm,openEditForm]),useEffect(()=>{refreshSeq>0&&onRefresh(projectId)},[refreshSeq,projectId,onRefresh]);let categoryCounts=useMemo2(()=>{let counts={all:state.items.length,rule:0,adr:0,pitfall:0,command:0,note:0};for(let item of state.items)item.category in counts&&(counts[item.category]+=1);return counts},[state.items]),filteredItems=useMemo2(()=>{let needle=search.trim().toLowerCase();return state.items.filter(item=>activeCategory!=="all"&&item.category!==activeCategory?!1:needle?item.title.toLowerCase().includes(needle)||item.content.toLowerCase().includes(needle)||item.tags.some(t=>t.toLowerCase().includes(needle)):!0)},[state.items,activeCategory,search]),handleManualRefresh=async()=>{setRefreshing(!0);try{await onRefresh(projectId)}finally{setRefreshing(!1)}},handleSubmit=async e=>{if(e.preventDefault(),!title.trim()||!content.trim()){sdk.ui.toast({message:"Title and content are required",tone:"warning",durationMs:2e3});return}setSaving(!0);try{await onSaveMemory(projectId,{...editingId?{id:editingId}:{},title:title.trim(),content:content.trim(),category,pinned,tags:tagsInput}),sdk.ui.toast({message:editingId?"Memory updated":"Memory saved",tone:"success",durationMs:1800}),setFormOpen(!1),resetForm()}catch(err){sdk.ui.toast({message:"Failed to save memory",detail:err instanceof Error?err.message:String(err),tone:"error"})}finally{setSaving(!1)}},handleTogglePin=async item=>{try{await onSaveMemory(projectId,{id:item.id,title:item.title,content:item.content,category:item.category,pinned:!item.pinned,tags:item.tags})}catch(err){sdk.ui.toast({message:"Failed to update pin state",detail:err instanceof Error?err.message:String(err),tone:"error"})}},handleDelete=async item=>{try{await onDeleteMemory(projectId,item.id),editingId===item.id&&(setFormOpen(!1),resetForm()),sdk.ui.toast({message:`Deleted "${item.title}"`,tone:"info",durationMs:1800})}catch(err){sdk.ui.toast({message:"Failed to delete memory",detail:err instanceof Error?err.message:String(err),tone:"error"})}},handleExportMarkdown=async()=>{setExporting(!0);try{let res=await sdk.worker.call("memory.exportMarkdown",{},projectId?{projectId}:void 0);if(res?.written){let count=res.count??0;sdk.ui.toast({message:`Exported ${count} memor${count===1?"y":"ies"} to ${res.path??"docs/PROJECT_MEMORY.md"}`,tone:"success",durationMs:2600})}else sdk.ui.toast({message:"Could not write docs/PROJECT_MEMORY.md",detail:res?.error||"Workspace filesystem is read-only or unavailable.",tone:"warning",durationMs:3200})}catch(err){sdk.ui.toast({message:"Export failed",detail:err instanceof Error?err.message:String(err),tone:"error"})}finally{setExporting(!1)}};return jsxs3("div",{className:"pm-studio",children:[jsxs3("header",{className:"pm-studio-header",children:[jsxs3("div",{className:"pm-studio-brand",children:[jsx5(Brain,{size:17,className:"pm-icon-active","aria-hidden":"true"}),jsxs3("div",{className:"pm-studio-title-wrap",children:[jsx5("div",{className:"pm-studio-title",children:"Project Memory Studio"}),jsxs3("div",{className:"pm-studio-subtitle",children:[state.items.length," entries \xB7 ",state.pinnedCount," pinned",state.storageMode==="memory"?" \xB7 in-memory fallback":" \xB7 .atelier/project-memory.json"]})]})]}),jsxs3("div",{className:"pm-studio-actions",children:[jsx5(HostTooltip,{content:"Automatically inject pinned and relevant memories into prompts",children:jsxs3("label",{className:"pm-switch-label",children:[jsx5(Switch,{checked:state.autoInject,"aria-label":"Auto-Inject project memories",onCheckedChange:checked=>{onToggleAutoInject(projectId,checked)}}),jsx5("span",{children:"Auto-Inject"})]})}),jsx5(Button,{type:"button",variant:"ghost",size:"icon-sm",disabled:refreshing,title:"Refresh memories","aria-label":"Refresh memories",onClick:()=>{handleManualRefresh()},children:jsx5(RefreshCw,{size:13,className:refreshing?"pm-spin":void 0,"aria-hidden":"true"})}),jsxs3(Button,{type:"button",variant:"outline",size:"sm",className:"pm-btn-sm",disabled:exporting,title:"Write docs/PROJECT_MEMORY.md",onClick:()=>{handleExportMarkdown()},children:[jsx5(Download,{size:12,"aria-hidden":"true"}),jsx5("span",{children:exporting?"Exporting...":"Export Markdown"})]}),jsxs3(Button,{type:"button",variant:"default",size:"sm",className:"pm-btn-sm",onClick:()=>formOpen&&!editingId?setFormOpen(!1):openNewForm(),children:[jsx5(Plus,{size:12,"aria-hidden":"true"}),jsx5("span",{children:"Add Memory"})]})]})]}),jsxs3("div",{className:"pm-toolbar",children:[jsx5("div",{className:"pm-tabs",role:"tablist","aria-label":"Filter by category",children:CATEGORIES.map(cat=>jsxs3("button",{type:"button",role:"tab","aria-selected":activeCategory===cat.id,className:"pm-tab-btn","data-active":activeCategory===cat.id?"true":"false",onClick:()=>setActiveCategory(cat.id),children:[jsx5("span",{children:cat.label}),categoryCounts[cat.id]>0&&jsx5("span",{className:"pm-tab-count",children:categoryCounts[cat.id]})]},cat.id))}),jsxs3("div",{className:"pm-search-wrap",children:[jsx5("span",{className:"pm-search-icon","aria-hidden":"true",children:jsx5(Search,{size:12})}),jsx5(Input,{type:"text",className:"pm-search-input",value:search,"aria-label":"Search memories",onChange:e=>setSearch(e.target.value),placeholder:"Search title, content, or #tag..."}),search&&jsx5(HostTooltip,{content:"Clear search",children:jsx5("button",{type:"button",className:"pm-icon-btn pm-search-clear",onClick:()=>setSearch(""),"aria-label":"Clear search",children:jsx5(X,{size:11,"aria-hidden":"true"})})})]})]}),jsxs3("div",{className:"pm-studio-main",children:[state.error&&jsxs3("div",{className:"pm-error-banner",role:"alert",children:[jsx5(CircleExclamationPoint,{size:14,"aria-hidden":"true"}),jsx5("span",{children:state.error})]}),formOpen&&jsx5(MemoryForm,{editingId,title,category,content,tagsInput,pinned,saving,ui,setTitle,setCategory,setContent,setTagsInput,setPinned,onClose:()=>{setFormOpen(!1),resetForm()},onSubmit:e=>{handleSubmit(e)}}),jsx5(MemoryCardList,{filteredItems,totalItemsCount:state.items.length,formOpen,ui,onOpenNewForm:openNewForm,onTogglePin:handleTogglePin,onEdit:openEditForm,onDelete:handleDelete})]})]})}var styles_default=`/**
 * @file examples/plugins/project-memory/src/client/styles.css
 * @implementation Project Memory \u6839\u4F5C\u7528\u57DF\u3001\u8F93\u5165\u5DE5\u5177\u680F\u5FBD\u7AE0\u3001\u4FA7\u8FB9\u680F\u901F\u89C8\u4E0E\u5206\u7C7B\u6807\u7B7E\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* Project Memory \u2014 Scoped Styles (Atelier --ui-* design tokens) */

[data-plugin-id='community.project-memory'] {
  --pm-radius: var(--radius-sm, 6px);
  --pm-bg: var(--ui-background);
  --pm-fg: var(--ui-foreground);
  --pm-card: var(--ui-card);
  --pm-sidebar: var(--ui-sidebar);
  --pm-surface: var(--ui-muted);
  --pm-muted: var(--ui-muted-foreground);
  --pm-hover: var(--ui-accent);
  --pm-active: var(--ui-selected);
  --pm-primary: var(--ui-primary);
  --pm-primary-fg: var(--ui-primary-foreground);
  --pm-border: var(--ui-border);
  --pm-success: var(--ui-success);
  --pm-warning: var(--ui-warning);
  --pm-danger: var(--ui-destructive);
  --pm-info: var(--ui-info);

  color: var(--pm-fg);
  font-family: var(--font-body, system-ui, -apple-system, sans-serif);
}

/* \u2500\u2500 Composer Toolbar Pill \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-pill-group {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  border: 1px solid var(--pm-border);
  background: var(--pm-bg);
  overflow: hidden;
  transition:
    border-color 120ms ease,
    background-color 120ms ease,
    opacity 120ms ease;
}

[data-plugin-id='community.project-memory'] .pm-pill-group[data-enabled='true'] {
  border-color: color-mix(in srgb, var(--pm-primary) 35%, var(--pm-border));
  background: color-mix(in srgb, var(--pm-primary) 8%, var(--pm-bg));
}

[data-plugin-id='community.project-memory'] .pm-pill-group[data-enabled='false'] {
  opacity: 0.68;
}

[data-plugin-id='community.project-memory'] .pm-pill-main {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border: none;
  background: transparent;
  color: var(--pm-fg);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease;
}

[data-plugin-id='community.project-memory'] .pm-pill-main:hover {
  background: var(--pm-hover);
}

[data-plugin-id='community.project-memory'] .pm-pill-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 6px;
  border: none;
  border-left: 1px solid var(--pm-border);
  background: transparent;
  color: var(--pm-muted);
  cursor: pointer;
  height: 22px;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.project-memory'] .pm-pill-toggle:hover {
  background: var(--pm-hover);
  color: var(--pm-fg);
}

[data-plugin-id='community.project-memory'] .pm-icon-active {
  color: var(--pm-primary);
}

[data-plugin-id='community.project-memory'] .pm-icon-muted {
  color: var(--pm-muted);
}

/* \u2500\u2500 Sidebar Quick List (no redundant outer chrome; host wraps sidebar-section) \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-sidebar-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

[data-plugin-id='community.project-memory'] .pm-sidebar-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 0 2px;
}

[data-plugin-id='community.project-memory'] .pm-sidebar-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--pm-muted);
  min-width: 0;
}

[data-plugin-id='community.project-memory'] .pm-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  flex-shrink: 0;
  background: var(--pm-muted);
  opacity: 0.45;
}

[data-plugin-id='community.project-memory'] .pm-status-dot[data-active='true'] {
  background: var(--pm-success);
  opacity: 1;
}

[data-plugin-id='community.project-memory'] .pm-sidebar-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

[data-plugin-id='community.project-memory'] .pm-sidebar-empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: var(--pm-radius);
  border: 1px dashed var(--pm-border);
  font-size: 11px;
  line-height: 1.4;
  color: var(--pm-muted);
}

[data-plugin-id='community.project-memory'] .pm-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 4px 6px;
  border: none;
  border-radius: var(--pm-radius);
  background: transparent;
  color: var(--pm-fg);
  font-size: 12px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition: background-color 100ms ease;
}

[data-plugin-id='community.project-memory'] .pm-row:hover {
  background: var(--pm-hover);
}

[data-plugin-id='community.project-memory'] .pm-row-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.project-memory'] .pm-view-all-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  align-self: flex-start;
  padding: 3px 6px;
  border: none;
  border-radius: var(--pm-radius);
  background: transparent;
  color: var(--pm-muted);
  font-size: 11px;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.project-memory'] .pm-view-all-btn:hover {
  background: var(--pm-hover);
  color: var(--pm-fg);
}

/* \u2500\u2500 Category Badges & Tags \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-cat-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  flex-shrink: 0;
  line-height: 1.4;
  border: 1px solid transparent;
}

[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-rule {
  color: var(--pm-success);
  background: color-mix(in srgb, var(--pm-success) 14%, transparent);
  border-color: color-mix(in srgb, var(--pm-success) 24%, transparent);
}

[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-adr {
  color: var(--pm-info);
  background: color-mix(in srgb, var(--pm-info) 14%, transparent);
  border-color: color-mix(in srgb, var(--pm-info) 24%, transparent);
}

[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-pitfall {
  color: var(--pm-warning);
  background: color-mix(in srgb, var(--pm-warning) 15%, transparent);
  border-color: color-mix(in srgb, var(--pm-warning) 26%, transparent);
}

[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-command {
  color: color-mix(in srgb, var(--pm-info) 65%, var(--pm-danger));
  background: color-mix(
    in srgb,
    color-mix(in srgb, var(--pm-info) 65%, var(--pm-danger)) 14%,
    transparent
  );
  border-color: color-mix(
    in srgb,
    color-mix(in srgb, var(--pm-info) 65%, var(--pm-danger)) 24%,
    transparent
  );
}

[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-note {
  color: var(--pm-muted);
  background: var(--pm-surface);
  border-color: var(--pm-border);
}

[data-plugin-id='community.project-memory'] .pm-tag {
  display: inline-flex;
  align-items: center;
  border-radius: 4px;
  padding: 1px 6px;
  font-size: 10.5px;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  background: var(--pm-surface);
  color: var(--pm-muted);
  border: 1px solid var(--pm-border);
}
`;var studio_default=`/**
 * @file examples/plugins/project-memory/src/client/styles/studio.css
 * @implementation Project Memory \u7BA1\u7406\u53F0\u5E03\u5C40\u3001\u7B5B\u9009\u641C\u7D22\u680F\u4E0E\u5185\u8054\u8868\u5355\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Studio Surface Layout \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-studio {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--pm-bg);
}

[data-plugin-id='community.project-memory'] .pm-studio-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--pm-border);
  background: var(--pm-card);
}

[data-plugin-id='community.project-memory'] .pm-studio-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

[data-plugin-id='community.project-memory'] .pm-studio-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

[data-plugin-id='community.project-memory'] .pm-studio-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--pm-fg);
  line-height: 1.3;
}

[data-plugin-id='community.project-memory'] .pm-studio-subtitle {
  font-size: 11px;
  color: var(--pm-muted);
  line-height: 1.3;
}

[data-plugin-id='community.project-memory'] .pm-studio-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id='community.project-memory'] .pm-switch-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--pm-muted);
  cursor: pointer;
  user-select: none;
}

/* \u2500\u2500 Filter & Search Bar \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--pm-border);
  background: var(--pm-card);
}

[data-plugin-id='community.project-memory'] .pm-tabs {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  padding: 2px;
  border-radius: calc(var(--pm-radius) + 1px);
  background: var(--pm-surface);
  border: 1px solid var(--pm-border);
}

[data-plugin-id='community.project-memory'] .pm-tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border: 1px solid transparent;
  border-radius: var(--pm-radius);
  background: transparent;
  color: var(--pm-muted);
  font-size: 11.5px;
  line-height: 1.35;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    color 120ms ease,
    border-color 120ms ease;
}

[data-plugin-id='community.project-memory'] .pm-tab-btn:hover {
  background: var(--pm-hover);
  color: var(--pm-fg);
}

[data-plugin-id='community.project-memory'] .pm-tab-btn[data-active='true'] {
  background: var(--pm-card);
  border-color: var(--pm-border);
  color: var(--pm-fg);
  font-weight: 500;
}

[data-plugin-id='community.project-memory'] .pm-tab-count {
  font-size: 10px;
  color: var(--pm-muted);
}

[data-plugin-id='community.project-memory'] .pm-search-wrap {
  position: relative;
  min-width: 200px;
  flex: 0 1 280px;
}

[data-plugin-id='community.project-memory'] .pm-search-icon {
  position: absolute;
  left: 9px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--pm-muted);
  pointer-events: none;
  display: inline-flex;
}

[data-plugin-id='community.project-memory'] .pm-search-input {
  height: 28px;
  font-size: 12px;
  padding-left: 28px;
  padding-right: 26px;
}

[data-plugin-id='community.project-memory'] .pm-search-clear {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  width: 20px;
  height: 20px;
}

/* \u2500\u2500 Main Scroll Area \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-studio-main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

[data-plugin-id='community.project-memory'] .pm-error-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--pm-radius);
  border: 1px solid color-mix(in srgb, var(--pm-danger) 35%, transparent);
  background: color-mix(in srgb, var(--pm-danger) 9%, transparent);
  color: var(--pm-danger);
  font-size: 12px;
}

/* \u2500\u2500 Cards & Inline Form \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: calc(var(--pm-radius) + 2px);
  border: 1px solid var(--pm-border);
  background: var(--pm-card);
  transition: border-color 120ms ease;
}

[data-plugin-id='community.project-memory'] .pm-card:hover {
  border-color: color-mix(in srgb, var(--pm-primary) 28%, var(--pm-border));
}

[data-plugin-id='community.project-memory'] .pm-card[data-pinned='true'] {
  border-left: 3px solid var(--pm-primary);
}

[data-plugin-id='community.project-memory'] .pm-form-card {
  border-color: color-mix(in srgb, var(--pm-primary) 40%, var(--pm-border));
  background: color-mix(in srgb, var(--pm-primary) 3%, var(--pm-card));
}

[data-plugin-id='community.project-memory'] .pm-form-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id='community.project-memory'] .pm-form-heading {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--pm-fg);
}

[data-plugin-id='community.project-memory'] .pm-form-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}

[data-plugin-id='community.project-memory'] .pm-form-title-input {
  flex: 1 1 240px;
  min-width: 0;
  height: 30px;
  font-size: 12px;
}

[data-plugin-id='community.project-memory'] .pm-textarea {
  width: 100%;
  min-width: 0;
  min-height: 84px;
  padding: 8px 10px;
  border-radius: var(--pm-radius);
  border: 1px solid var(--pm-border);
  background: var(--pm-bg);
  color: var(--pm-fg);
  font-size: 12px;
  font-family: inherit;
  line-height: 1.45;
  resize: vertical;
  outline: none;
  box-sizing: border-box;
  transition: border-color 120ms ease;
}

[data-plugin-id='community.project-memory'] .pm-textarea:focus {
  border-color: var(--pm-primary);
}

[data-plugin-id='community.project-memory'] .pm-form-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id='community.project-memory'] .pm-form-meta-inputs {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1 1 240px;
  flex-wrap: wrap;
}

[data-plugin-id='community.project-memory'] .pm-tags-input {
  max-width: 240px;
  height: 28px;
  font-size: 12px;
}

[data-plugin-id='community.project-memory'] .pm-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--pm-fg);
  cursor: pointer;
  user-select: none;
}

[data-plugin-id='community.project-memory'] .pm-form-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
`;var cards_default=`/**
 * @file examples/plugins/project-memory/src/client/styles/cards.css
 * @implementation Project Memory \u5361\u7247\u5185\u5BB9\u3001\u7A7A\u72B6\u6001\u3001\u7D27\u51D1\u6309\u94AE\u4E0E\u52A8\u753B\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Card Internals \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id='community.project-memory'] .pm-card-heading {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  min-width: 0;
}

[data-plugin-id='community.project-memory'] .pm-card-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--pm-fg);
  word-break: break-word;
}

[data-plugin-id='community.project-memory'] .pm-pinned-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10.5px;
  color: var(--pm-primary);
  font-weight: 500;
}

[data-plugin-id='community.project-memory'] .pm-card-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

[data-plugin-id='community.project-memory'] .pm-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--pm-muted);
  border-radius: 5px;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.project-memory'] .pm-icon-btn:hover {
  background: var(--pm-hover);
  color: var(--pm-fg);
}

[data-plugin-id='community.project-memory'] .pm-icon-btn-danger:hover {
  background: color-mix(in srgb, var(--pm-danger) 12%, transparent);
  color: var(--pm-danger);
}

[data-plugin-id='community.project-memory'] .pm-card-content {
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--pm-fg);
  white-space: pre-wrap;
  word-break: break-word;
}

[data-plugin-id='community.project-memory'] .pm-code-block {
  margin: 0;
  padding: 7px 10px;
  border-radius: var(--pm-radius);
  background: var(--pm-surface);
  border: 1px solid var(--pm-border);
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--pm-fg);
  white-space: pre-wrap;
  word-break: break-word;
}

[data-plugin-id='community.project-memory'] .pm-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 2px;
}

[data-plugin-id='community.project-memory'] .pm-tags-row {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

[data-plugin-id='community.project-memory'] .pm-updated-at {
  font-size: 10.5px;
  color: var(--pm-muted);
}

/* \u2500\u2500 Empty State \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-empty-state {
  padding: 32px 16px;
  text-align: center;
  color: var(--pm-muted);
  font-size: 12.5px;
  border: 1px dashed var(--pm-border);
  border-radius: calc(var(--pm-radius) + 2px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  background: var(--pm-card);
}

/* \u2500\u2500 Compact Host Button Overrides \u2500\u2500 */
[data-plugin-id='community.project-memory'] .pm-btn-xs {
  height: 22px;
  padding: 0 7px;
  font-size: 11px;
  gap: 4px;
}

[data-plugin-id='community.project-memory'] .pm-btn-sm {
  height: 28px;
  padding: 0 10px;
  font-size: 11.5px;
  gap: 5px;
}

[data-plugin-id='community.project-memory'] .pm-spin {
  animation: pm-spin-anim 900ms linear infinite;
}

@keyframes pm-spin-anim {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
`;import{jsx as jsx6,jsxs as jsxs4}from"react/jsx-runtime";var stylesText=[styles_default,studio_default,cards_default].join(`

`),STYLE_SELECTOR=`style[data-atelier-plugin="${PLUGIN_ID}"]`;function injectStyles(){if(typeof document>"u")return()=>{};let styleEl=document.head.querySelector(STYLE_SELECTOR);return styleEl||(styleEl=document.createElement("style"),styleEl.setAttribute("data-atelier-plugin",PLUGIN_ID),styleEl.textContent=stylesText,document.head.appendChild(styleEl)),()=>{let existing=document.head.querySelector(STYLE_SELECTOR);existing&&existing.remove()}}var cleanupStyles=null;function activate(sdk){setPluginHostTooltip(sdk),cleanupStyles=injectStyles();let hostUi={Button:sdk.ui.components.Button,Badge:sdk.ui.components.Badge,Input:sdk.ui.components.Input,Switch:sdk.ui.components.Switch,Checkbox:sdk.ui.components.Checkbox,Textarea:sdk.ui.components.Textarea},listeners=new Set,stateByProject=new Map;function getProjectKey(projectId){return projectId||"__global__"}function getSnapshot(projectId){let key=getProjectKey(projectId);return stateByProject.get(key)||{autoInject:!0,items:[],pinnedCount:0,storageMode:"fs",loading:!0,error:""}}function setSnapshot(projectId,next){let key=getProjectKey(projectId);stateByProject.set(key,next);for(let fn of listeners)fn(key,next)}function snapshotFromResponse(res,fallbackItems=[],autoInjectDefault=!0){let items=Array.isArray(res?.items)?res.items:fallbackItems;return{autoInject:res?.autoInject!==void 0?!!res.autoInject:autoInjectDefault,items,pinnedCount:typeof res?.pinnedCount=="number"?res.pinnedCount:items.filter(item=>item.pinned).length,storageMode:res?.storageMode==="memory"?"memory":"fs",loading:!1,error:""}}async function refreshMemories(projectId){let prev=getSnapshot(projectId);try{let res=await sdk.worker.call("memory.list",{},projectId?{projectId}:void 0);setSnapshot(projectId,snapshotFromResponse(res))}catch(err){setSnapshot(projectId,{...prev,loading:!1,error:err instanceof Error?err.message:String(err)})}}async function toggleAutoInject(projectId,nextValue){try{let res=await sdk.worker.call("memory.setAutoInject",{enabled:nextValue},projectId?{projectId}:void 0);setSnapshot(projectId,snapshotFromResponse(res,getSnapshot(projectId).items,!!res?.autoInject)),sdk.ui.toast({message:nextValue?"Project Memory auto-inject enabled":"Project Memory auto-inject paused",tone:"info",durationMs:1800})}catch(err){sdk.ui.toast({message:"Failed to update auto-inject",detail:err instanceof Error?err.message:String(err),tone:"error"})}}async function saveMemory(projectId,payload){let res=await sdk.worker.call("memory.upsert",payload,projectId?{projectId}:void 0);return setSnapshot(projectId,snapshotFromResponse(res)),res}async function deleteMemory(projectId,id){let res=await sdk.worker.call("memory.delete",{id},projectId?{projectId}:void 0);return setSnapshot(projectId,snapshotFromResponse(res)),res}function useProjectMemory(projectId){let key=getProjectKey(projectId),[state,setState]=useState2(()=>getSnapshot(projectId));return useEffect2(()=>{let alive=!0;setState(getSnapshot(projectId));let onChange=(changedKey,nextState)=>{alive&&changedKey===key&&setState(nextState)};listeners.add(onChange),refreshMemories(projectId);let unsubEvent=null;return sdk.worker.onEvent(evt=>{evt?.event==="memory.updated"&&refreshMemories(projectId)},projectId?{projectId}:void 0).then(fn=>{alive?unsubEvent=fn:fn?.()}).catch(()=>{}),()=>{alive=!1,listeners.delete(onChange),unsubEvent?.()}},[projectId,key]),state}let openStudio=(params={})=>{sdk.ui.openSurface({surfaceId:"memory-studio",resourceKey:"memory-studio",title:"Project Memory",params})};function ComposerMemoryIndicator({projectId}){let state=useProjectMemory(projectId),enabled=state.autoInject,pinnedCount=state.pinnedCount;return jsx6(HostTooltip,{content:enabled?`${pinnedCount} pinned project memor${pinnedCount===1?"y":"ies"} auto-injected into prompts`:"Project Memory auto-inject is paused (click toggle to enable)",children:jsxs4("div",{className:"pm-pill-group","data-enabled":enabled?"true":"false",children:[jsxs4("button",{type:"button",className:"pm-pill-main",onClick:()=>openStudio(),children:[jsx6(Brain,{size:12,className:enabled?"pm-icon-active":"pm-icon-muted","aria-hidden":"true"}),jsxs4("span",{children:["Memory: ",pinnedCount]})]}),jsx6(HostTooltip,{content:enabled?"Disable auto-inject":"Enable auto-inject",children:jsx6("button",{type:"button",className:"pm-pill-toggle","aria-label":enabled?"Disable auto-inject":"Enable auto-inject",onClick:e=>{e.stopPropagation(),toggleAutoInject(projectId,!enabled)},children:jsx6(Power,{size:11,className:enabled?"pm-icon-active":"pm-icon-muted","aria-hidden":"true"})})})]})})}function SidebarMemoryQuickList({projectId}){let state=useProjectMemory(projectId),{Button,Badge}=hostUi,pinnedItems=useMemo3(()=>state.items.filter(item=>item.pinned).slice(0,6),[state.items]);return jsxs4("div",{className:"pm-sidebar-body",children:[jsxs4("div",{className:"pm-sidebar-meta",children:[jsxs4("div",{className:"pm-sidebar-stats",children:[jsx6(HostTooltip,{content:state.autoInject?"Auto-inject active":"Auto-inject paused",children:jsx6("span",{className:"pm-status-dot","data-active":state.autoInject?"true":"false"})}),jsxs4("span",{children:[state.pinnedCount," pinned \xB7 ",state.items.length," total"]})]}),jsxs4(Button,{type:"button",variant:"outline",size:"xs",className:"pm-btn-xs",title:"Add a new project memory",onClick:()=>openStudio({compose:!0}),children:[jsx6(Plus,{size:11,"aria-hidden":"true"}),jsx6("span",{children:"Add"})]})]}),pinnedItems.length===0?jsxs4("div",{className:"pm-sidebar-empty",children:[jsx6("span",{children:state.loading?"Loading project memories...":"No pinned memories yet. Pin rules or ADRs to auto-inject them into every session."}),!state.loading&&jsx6("div",{children:jsxs4(Button,{type:"button",variant:"outline",size:"xs",className:"pm-btn-xs",onClick:()=>openStudio({compose:!0}),children:[jsx6(Plus,{size:11,"aria-hidden":"true"}),jsx6("span",{children:"Add Memory"})]})})]}):jsxs4("div",{className:"pm-sidebar-list",children:[pinnedItems.map(item=>jsx6(HostTooltip,{content:`${item.title}
${item.content}`,children:jsxs4("button",{type:"button",className:"pm-row",onClick:()=>openStudio({editId:item.id}),children:[jsx6(CategoryBadge,{category:item.category,Badge}),jsx6("span",{className:"pm-row-title",children:item.title})]})},item.id)),state.items.length>pinnedItems.length&&jsxs4("button",{type:"button",className:"pm-view-all-btn",onClick:()=>openStudio(),children:[jsxs4("span",{children:["View all ",state.items.length," memories"]}),jsx6(ArrowRight,{size:11,"aria-hidden":"true"})]})]})]})}function MemoryStudioSurfaceHost(props){let state=useProjectMemory(props.projectId),stableRefresh=useCallback2(pid=>refreshMemories(pid),[]),stableToggle=useCallback2((pid,next)=>toggleAutoInject(pid,next),[]),stableSave=useCallback2((pid,payload)=>saveMemory(pid,payload),[]),stableDelete=useCallback2((pid,id)=>deleteMemory(pid,id),[]);return jsx6(MemoryStudioSurface,{...props,sdk,ui:hostUi,state,onRefresh:stableRefresh,onToggleAutoInject:stableToggle,onSaveMemory:stableSave,onDeleteMemory:stableDelete})}let disposables=[sdk.ui.registerSlot({id:"memory-indicator",slot:"composer-toolbar",order:20,render:ComposerMemoryIndicator}),sdk.ui.registerSlot({id:"memory-quick-list",slot:"sidebar-section",order:25,render:SidebarMemoryQuickList}),sdk.ui.registerSurface({id:"memory-studio",title:"Project Memory",icon:"sparkles",singleton:!0,render:MemoryStudioSurfaceHost}),sdk.ui.registerCommand({id:"open-studio",title:"Project Memory: Open Memory Studio",titleZh:"\u9879\u76EE\u8BB0\u5FC6\uFF1A\u6253\u5F00\u8BB0\u5FC6\u5DE5\u4F5C\u53F0",description:"Manage project-level memories and auto-injection rules",descriptionZh:"\u7BA1\u7406\u9879\u76EE\u7EA7\u957F\u671F\u8BB0\u5FC6\u3001\u81EA\u52A8\u6CE8\u5165\u4E0E\u77E5\u8BC6\u6761\u76EE",run:()=>openStudio()})];return()=>{for(let dispose of disposables)try{dispose?.()}catch{}listeners.clear(),stateByProject.clear(),cleanupStyles?.(),cleanupStyles=null}}function deactivate(){clearPluginHostTooltip(),cleanupStyles?.(),cleanupStyles=null}export{activate,deactivate};
