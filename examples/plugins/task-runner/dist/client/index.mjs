// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.
import{useState as useState4}from"react";import{forwardRef as forwardRef2,createElement as createElement3}from"react";var toKebabCase=string=>string?.replace(/([a-z0-9])([A-Z])/g,"$1-$2").toLowerCase();function toLucideIconData(iconName,iconNode,aliases=[]){if(iconNode==null)throw new Error("[lucide]: iconNode is required when icon name is used");return{name:toKebabCase(iconName),size:24,node:iconNode,...aliases.length>0?{aliases}:{}}}var toCamelCase=string=>{let out="",upperNext=!1;for(let ch of string){if(ch==="-"||ch==="_"||ch<=" "){upperNext=out.length>0;continue}out.length===0?out+=ch.toLowerCase():out+=upperNext?ch.toUpperCase():ch,upperNext=!1}return out};var toPascalCase=string=>{let camelCase=toCamelCase(string);return camelCase.charAt(0).toUpperCase()+camelCase.slice(1)};import{forwardRef,createElement as createElement2}from"react";var mergeClasses=(...classes)=>{let tokens=new Set;for(let cls of classes)if(typeof cls=="string")for(let token of cls.split(/\s+/))token&&tokens.add(token);return[...tokens].join(" ")};var defaultAttributes={xmlns:"http://www.w3.org/2000/svg",width:24,height:24,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"};function isDefined(value){return value!=null}function buildLucideIconNode(icon,params={}){let attributeNames=params.attributeNames??{},getAttributeName=attributeName=>attributeNames[attributeName]??attributeName,viewBoxWidth=icon.size??icon.width??defaultAttributes.width,viewBoxHeight=icon.size??icon.height??defaultAttributes.height,aliasClassNames=icon.aliases?.filter(alias=>typeof alias=="string"&&alias.trim()!=="").map(alias=>`lucide-${alias}`)??[],iconClassNames=[...icon.name?[`lucide-${icon.name}`]:[],...aliasClassNames],classNamesFromClassName=params.className?.split(" ").filter(Boolean)??[],className=params.includeDefaultClasses===!1?mergeClasses(...classNamesFromClassName):mergeClasses("lucide",...iconClassNames,...classNamesFromClassName),calculatedStrokeWidth=params.absoluteStrokeWidth?Number(params.strokeWidth??defaultAttributes["stroke-width"])*Number(icon.size??icon.width??defaultAttributes.width)/Number(params.size??params.width??defaultAttributes.width):params.strokeWidth??defaultAttributes["stroke-width"];return["svg",{...Object.entries(defaultAttributes).reduce((attrs,[attrName,value])=>(attrs[getAttributeName(attrName)]=value,attrs),{}),..."color"in params&&params.color&&{[getAttributeName("stroke")]:params.color},..."size"in params&&isDefined(params.size)&&{[getAttributeName("width")]:params.size,[getAttributeName("height")]:params.size},..."width"in params&&isDefined(params.width)&&{[getAttributeName("width")]:params.width},..."height"in params&&isDefined(params.height)&&{[getAttributeName("height")]:params.height},[getAttributeName("stroke-width")]:calculatedStrokeWidth,...className&&{[getAttributeName("class")]:className},[getAttributeName("viewBox")]:`0 0 ${viewBoxWidth} ${viewBoxHeight}`,...params.hasA11yProp===!1?{[getAttributeName("aria-hidden")]:"true"}:{},..."attributes"in params&&params.attributes},icon.node.map(child=>{let[name,attrs,children]=child,nextAttrs=params.nonScalingStroke?{[getAttributeName("vector-effect")]:"non-scaling-stroke",...attrs}:attrs;return children?[name,nextAttrs,children]:[name,nextAttrs]})]}function buildLucideIconForReact(icon,params={}){return buildLucideIconNode(icon,{...params,attributeNames:{...params.attributeNames,class:"className","stroke-width":"strokeWidth","stroke-linecap":"strokeLinecap","stroke-linejoin":"strokeLinejoin","vector-effect":"vectorEffect"}})}var hasA11yProp=props=>{if(props==null||typeof props!="object")return!1;for(let prop in props)if(Object.prototype.hasOwnProperty.call(props,prop)&&(prop.startsWith("aria-")||prop==="role"||prop==="title")&&props[prop]!=null)return!0;return!1};import{createContext,useContext,useMemo,createElement}from"react";var LucideContext=createContext({});var useLucideContext=()=>useContext(LucideContext);var Icon=forwardRef(({color,size,width,height,strokeWidth,absoluteStrokeWidth,nonScalingStroke,className="",children,iconNode=[],icon={node:iconNode,aliases:[],size:24},...rest},ref)=>{let{size:contextSize=24,strokeWidth:contextStrokeWidth=2,absoluteStrokeWidth:contextAbsoluteStrokeWidth=!1,nonScalingStroke:contextNonScalingStroke=!1,color:contextColor="currentColor",className:contextClass=""}=useLucideContext()??{},hasAccessibleProp=!!children||hasA11yProp(rest),[name,svgAttributes,builtIconNode=[]]=buildLucideIconForReact(icon,{color:color??contextColor,width:width??size??contextSize,height:height??size??contextSize,strokeWidth:strokeWidth??contextStrokeWidth,absoluteStrokeWidth:absoluteStrokeWidth??contextAbsoluteStrokeWidth,nonScalingStroke:nonScalingStroke??contextNonScalingStroke,className:mergeClasses(contextClass,className),hasA11yProp:hasAccessibleProp,attributes:rest});return createElement2(name,{ref,...svgAttributes},[...builtIconNode.map(([tag,attrs])=>createElement2(tag,attrs)),...Array.isArray(children)?children:[children]])});function createLucideIcon(iconDataOrName,iconNode=[],aliases=[]){let iconData=typeof iconDataOrName=="string"?toLucideIconData(iconDataOrName,iconNode,aliases):iconDataOrName,Component=forwardRef2(({className,...props},ref)=>createElement3(Icon,{ref,icon:iconData,className,...props}));return iconData.name&&(Component.displayName=toPascalCase(iconData.name)),Component}var __iconData={name:"check",size:24,node:[["path",{d:"M20 6 9 17l-5-5",key:"1gmf2c"}]]};__iconData.node;var Check=createLucideIcon(__iconData);var __iconData2={name:"circle-check",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"m16 9-5.5 5.5L8 12",key:"xofnsj"}]],aliases:["check-circle-2"]};__iconData2.node;var CircleCheck=createLucideIcon(__iconData2);var __iconData3={name:"circle-x",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"m15 9-6 6",key:"1uzhvr"}],["path",{d:"m9 9 6 6",key:"z0biqf"}]],aliases:["x-circle"]};__iconData3.node;var CircleX=createLucideIcon(__iconData3);var __iconData4={name:"clock",size:24,node:[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["path",{d:"M12 6v6l4 2",key:"mmk7yg"}]]};__iconData4.node;var Clock=createLucideIcon(__iconData4);var __iconData5={name:"copy",size:24,node:[["rect",{width:"14",height:"14",x:"8",y:"8",rx:"2",ry:"2",key:"17jyea"}],["path",{d:"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",key:"zix9uf"}]]};__iconData5.node;var Copy=createLucideIcon(__iconData5);var __iconData6={name:"loader-circle",size:24,node:[["path",{d:"M21 12a9 9 0 1 1-6.219-8.56",key:"13zald"}]],aliases:["loader-2"]};__iconData6.node;var LoaderCircle=createLucideIcon(__iconData6);var __iconData7={name:"maximize-2",size:24,node:[["path",{d:"M15 3h6v6",key:"1q9fwt"}],["path",{d:"m21 3-7 7",key:"1l2asr"}],["path",{d:"m3 21 7-7",key:"tjx5ai"}],["path",{d:"M9 21H3v-6",key:"wtvkvv"}]]};__iconData7.node;var Maximize2=createLucideIcon(__iconData7);var __iconData8={name:"message-square-plus",size:24,node:[["path",{d:"M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z",key:"18887p"}],["path",{d:"M12 8v6",key:"1ib9pf"}],["path",{d:"M9 11h6",key:"1fldmi"}]]};__iconData8.node;var MessageSquarePlus=createLucideIcon(__iconData8);var __iconData9={name:"play",size:24,node:[["path",{d:"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z",key:"10ikf1"}]]};__iconData9.node;var Play=createLucideIcon(__iconData9);var __iconData10={name:"plus",size:24,node:[["path",{d:"M5 12h14",key:"1ays0h"}],["path",{d:"M12 5v14",key:"s699le"}]]};__iconData10.node;var Plus=createLucideIcon(__iconData10);var __iconData11={name:"refresh-cw",size:24,node:[["path",{d:"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",key:"v9h5vc"}],["path",{d:"M21 3v5h-5",key:"1q7to0"}],["path",{d:"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",key:"3uifl3"}],["path",{d:"M8 16H3v5",key:"1cv678"}]]};__iconData11.node;var RefreshCw=createLucideIcon(__iconData11);var __iconData12={name:"square",size:24,node:[["rect",{width:"18",height:"18",x:"3",y:"3",rx:"2",key:"afitv7"}]]};__iconData12.node;var Square=createLucideIcon(__iconData12);var __iconData13={name:"terminal",size:24,node:[["path",{d:"M12 19h8",key:"baeox8"}],["path",{d:"m4 17 6-6-6-6",key:"1yngyt"}]]};__iconData13.node;var Terminal=createLucideIcon(__iconData13);var __iconData14={name:"x",size:24,node:[["path",{d:"M18 6 6 18",key:"1bl5f8"}],["path",{d:"m6 6 12 12",key:"d8bk6v"}]]};__iconData14.node;var X=createLucideIcon(__iconData14);var styles_default=`/**
 * @file examples/plugins/task-runner/src/client/styles.css
 * @implementation Task Runner \u6839\u5BB9\u5668\u3001\u72B6\u6001\u680F\u89E6\u53D1\u5668\u3001\u52A8\u6548\u4E0E\u5DE5\u4F5C\u53F0\u5E95\u90E8\u63D2\u69FD\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

[data-plugin-id='community.task-runner'].tr-scope,
[data-plugin-id='community.task-runner'] .tr-scope {
  color: var(--ui-foreground, #141518);
  font-family: var(--font-body, system-ui, -apple-system, sans-serif);
  font-size: 12px;
  line-height: 1.4;
}

/* \u2500\u2500 Layout Containers \u2500\u2500 */

[data-plugin-id='community.task-runner'] .tr-drawer-root {
  display: flex;
  gap: 10px;
  height: 100%;
  min-height: 196px;
  min-width: 0;
  padding: 6px 8px;
  box-sizing: border-box;
}

[data-plugin-id='community.task-runner'] .tr-console-root {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 360px;
  min-width: 0;
  padding: 12px 14px;
  box-sizing: border-box;
  background: var(--ui-background, #f4f5f8);
}

[data-plugin-id='community.task-runner'] .tr-console-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

[data-plugin-id='community.task-runner'] .tr-console-split {
  display: flex;
  gap: 12px;
  flex: 1;
  min-height: 0;
  min-width: 0;
}

[data-plugin-id='community.task-runner'] .tr-error-banner {
  font-size: 11.5px;
  color: var(--ui-destructive, #b91c1c);
  background: color-mix(in srgb, var(--ui-destructive, #b91c1c) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--ui-destructive, #b91c1c) 28%, transparent);
  border-radius: var(--radius-sm, 6px);
  padding: 6px 8px;
}

/* \u2500\u2500 Status Bar Trigger \u2500\u2500 */

[data-plugin-id='community.task-runner'] .tr-status-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: none;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  border-radius: var(--radius-sm, 6px);
  padding: 2px 7px;
  font-size: 11px;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 110ms ease,
    color 110ms ease;
}

[data-plugin-id='community.task-runner'] .tr-status-btn:hover {
  background: var(--ui-accent, #e9ebef);
}

[data-plugin-id='community.task-runner'] .tr-status-btn[data-tone='running'] {
  color: var(--ui-info, #2563eb);
  font-weight: 500;
}

[data-plugin-id='community.task-runner'] .tr-status-btn[data-tone='passed'] {
  color: var(--ui-success, #16a34a);
  font-weight: 500;
}

[data-plugin-id='community.task-runner'] .tr-status-btn[data-tone='failed'] {
  color: var(--ui-destructive, #dc2626);
  font-weight: 500;
}

[data-plugin-id='community.task-runner'] .tr-status-btn[data-tone='stopped'] {
  color: var(--ui-warning, #d97706);
  font-weight: 500;
}

[data-plugin-id='community.task-runner'] .tr-status-label {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* \u2500\u2500 Animations \u2500\u2500 */

@keyframes tr-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

[data-plugin-id='community.task-runner'] .tr-spin {
  animation: tr-spin 1s linear infinite;
}

/* \u2500\u2500 Workbench ide-bottom-panel Slot \u2500\u2500 */

[data-plugin-id='community.task-runner'].tr-workbench-panel-root,
[data-plugin-id='community.task-runner'] .tr-workbench-panel-root {
  display: flex;
  gap: 8px;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  padding: 6px 8px;
  box-sizing: border-box;
  overflow: hidden;
  background: transparent;
}

[data-plugin-id='community.task-runner'] .tr-list-pane-panel {
  width: clamp(200px, 32%, 272px);
}

[data-plugin-id='community.task-runner'] .tr-duration,
[data-plugin-id='community.task-runner'] .tr-history-row-meta {
  font-variant-numeric: tabular-nums;
}
`;var panes_default=`/**
 * @file examples/plugins/task-runner/src/client/styles/panes.css
 * @implementation Task Runner \u5206\u6BB5\u6807\u7B7E\u3001\u4EFB\u52A1\u5217\u8868\u4E0E\u5386\u53F2\u5217\u8868\u9762\u677F\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Segmented Tabs (Console) \u2500\u2500 */

[data-plugin-id='community.task-runner'] .tr-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius-sm, 6px);
  background: var(--ui-muted, #eceef3);
  border: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id='community.task-runner'] .tr-tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border: 1px solid transparent;
  border-radius: calc(var(--radius-sm, 6px) - 2px);
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    color 120ms ease,
    border-color 120ms ease;
}

[data-plugin-id='community.task-runner'] .tr-tab-btn:hover {
  color: var(--ui-foreground, #141518);
  background: var(--ui-accent, #e9ebef);
}

[data-plugin-id='community.task-runner'] .tr-tab-btn[data-active='true'] {
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  border-color: var(--ui-border, #e4e5e9);
  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.06));
}

/* \u2500\u2500 Left Task / History Pane \u2500\u2500 */

[data-plugin-id='community.task-runner'] .tr-list-pane {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  border-right: 1px solid var(--ui-border, #e4e5e9);
  padding-right: 10px;
}

[data-plugin-id='community.task-runner'] .tr-list-pane-drawer {
  width: 268px;
}

[data-plugin-id='community.task-runner'] .tr-list-pane-console {
  width: 300px;
}

[data-plugin-id='community.task-runner'] .tr-history-list {
  gap: 4px;
  overflow-y: auto;
}

[data-plugin-id='community.task-runner'] .tr-toolbar-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

[data-plugin-id='community.task-runner'] .tr-compact-input {
  height: 26px !important;
  font-size: 11.5px !important;
  padding: 0 8px !important;
  flex: 1;
  min-width: 0;
}

[data-plugin-id='community.task-runner'] .tr-mono-input {
  font-family: var(
    --font-mono,
    ui-monospace,
    SFMono-Regular,
    Menlo,
    Monaco,
    Consolas,
    monospace
  ) !important;
}

[data-plugin-id='community.task-runner'] .tr-icon-action {
  flex-shrink: 0;
}

[data-plugin-id='community.task-runner'] .tr-source-filters {
  display: flex;
  align-items: center;
  gap: 3px;
  flex-wrap: wrap;
}

[data-plugin-id='community.task-runner'] .tr-filter-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 10.5px;
  line-height: 1.5;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 110ms ease,
    color 110ms ease,
    border-color 110ms ease;
}

[data-plugin-id='community.task-runner'] .tr-filter-chip:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id='community.task-runner'] .tr-filter-chip[data-active='true'] {
  background: var(--ui-selected, #e2e4ea);
  color: var(--ui-foreground, #141518);
  border-color: color-mix(in srgb, var(--ui-primary, #18181b) 28%, transparent);
  font-weight: 500;
}

[data-plugin-id='community.task-runner'] .tr-scroll-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

[data-plugin-id='community.task-runner'] .tr-empty-hint {
  font-size: 11.5px;
  color: var(--ui-muted-foreground, #595d66);
  padding: 8px 4px;
}

/* \u2500\u2500 Task & History Rows \u2500\u2500 */

[data-plugin-id='community.task-runner'] .tr-task-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 4px 6px;
  border-radius: var(--radius-sm, 6px);
  background: transparent;
  color: inherit;
  cursor: pointer;
  box-sizing: border-box;
  transition: background-color 100ms ease;
}

[data-plugin-id='community.task-runner'] .tr-task-row:hover {
  background: var(--ui-accent, #e9ebef);
}

[data-plugin-id='community.task-runner'] .tr-task-row:focus-visible {
  outline: 1.5px solid var(--ui-primary, #18181b);
  outline-offset: -1px;
}

[data-plugin-id='community.task-runner'] .tr-task-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

[data-plugin-id='community.task-runner'] .tr-row-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: calc(var(--radius-sm, 6px) - 1px);
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition:
    background-color 100ms ease,
    color 100ms ease;
}

[data-plugin-id='community.task-runner'] .tr-row-icon-btn:hover {
  background: var(--ui-selected, #e2e4ea);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id='community.task-runner'] .tr-play-btn {
  color: var(--ui-primary, #18181b);
}

[data-plugin-id='community.task-runner'] .tr-history-row {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
  width: 100%;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm, 6px);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 100ms ease,
    border-color 100ms ease;
}

[data-plugin-id='community.task-runner'] .tr-history-row:hover {
  background: var(--ui-accent, #e9ebef);
}

[data-plugin-id='community.task-runner'] .tr-history-row[data-active='true'] {
  background: var(--ui-selected, #e2e4ea);
  border-color: var(--ui-border, #e4e5e9);
}

[data-plugin-id='community.task-runner'] .tr-history-row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

[data-plugin-id='community.task-runner'] .tr-history-name {
  font-weight: 500;
}

[data-plugin-id='community.task-runner'] .tr-history-row-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 10.5px;
  color: var(--ui-muted-foreground, #595d66);
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
}
`;var output_default=`/**
 * @file examples/plugins/task-runner/src/client/styles/output.css
 * @implementation Task Runner \u8F93\u51FA\u89C6\u53E3\u4E0E\u72B6\u6001\u6765\u6E90\u5FBD\u7AE0\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Output Viewport \u2500\u2500 */

[data-plugin-id='community.task-runner'] .tr-output-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id='community.task-runner'] .tr-output-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id='community.task-runner'] .tr-output-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

[data-plugin-id='community.task-runner'] .tr-run-title {
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.task-runner'] .tr-muted-label {
  font-size: 12px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id='community.task-runner'] .tr-duration {
  font-size: 11px;
  color: var(--ui-muted-foreground, #595d66);
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  flex-shrink: 0;
}

[data-plugin-id='community.task-runner'] .tr-output-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

[data-plugin-id='community.task-runner'] .tr-compact-btn {
  gap: 4px !important;
  font-size: 11px !important;
}

[data-plugin-id='community.task-runner'] .tr-command-line {
  font-size: 11px;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  color: var(--ui-muted-foreground, #595d66);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.task-runner'] .tr-log {
  margin: 0;
  padding: 10px 12px;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
  font-size: 11.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  overflow: auto;
  flex: 1;
  min-height: 0;
  color: var(--ui-foreground, #141518);
  background: var(--ui-card, #ffffff);
  border: 1px solid var(--ui-border, #e4e5e9);
  border-radius: var(--radius-sm, 6px);
}

/* \u2500\u2500 Badges (Status & Source) \u2500\u2500 */

[data-plugin-id='community.task-runner'] .tr-status-badge {
  display: inline-flex !important;
  align-items: center !important;
  gap: 4px !important;
  height: 18px !important;
  padding: 0 7px !important;
  font-size: 10px !important;
  font-family: var(
    --font-mono,
    ui-monospace,
    SFMono-Regular,
    Menlo,
    Monaco,
    Consolas,
    monospace
  ) !important;
  font-weight: 600 !important;
  flex-shrink: 0;
  white-space: nowrap;
}

[data-plugin-id='community.task-runner'] .tr-tone-running {
  color: var(--ui-info, #2563eb) !important;
  background: color-mix(in srgb, var(--ui-info, #2563eb) 14%, transparent) !important;
  border-color: color-mix(in srgb, var(--ui-info, #2563eb) 32%, transparent) !important;
}

[data-plugin-id='community.task-runner'] .tr-tone-passed {
  color: var(--ui-success, #16a34a) !important;
  background: color-mix(in srgb, var(--ui-success, #16a34a) 14%, transparent) !important;
  border-color: color-mix(in srgb, var(--ui-success, #16a34a) 32%, transparent) !important;
}

[data-plugin-id='community.task-runner'] .tr-tone-failed {
  color: var(--ui-destructive, #dc2626) !important;
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 14%, transparent) !important;
  border-color: color-mix(in srgb, var(--ui-destructive, #dc2626) 32%, transparent) !important;
}

[data-plugin-id='community.task-runner'] .tr-tone-stopped {
  color: var(--ui-warning, #d97706) !important;
  background: color-mix(in srgb, var(--ui-warning, #d97706) 14%, transparent) !important;
  border-color: color-mix(in srgb, var(--ui-warning, #d97706) 32%, transparent) !important;
}

[data-plugin-id='community.task-runner'] .tr-tone-idle {
  color: var(--ui-muted-foreground, #595d66) !important;
  background: var(--ui-muted, #eceef3) !important;
  border-color: var(--ui-border, #e4e5e9) !important;
}

[data-plugin-id='community.task-runner'] .tr-source-badge {
  height: 17px !important;
  padding: 0 6px !important;
  font-size: 10px !important;
  font-family: var(
    --font-mono,
    ui-monospace,
    SFMono-Regular,
    Menlo,
    Monaco,
    Consolas,
    monospace
  ) !important;
  font-weight: 600 !important;
  flex-shrink: 0;
  border: none !important;
}

[data-plugin-id='community.task-runner'] .tr-src-npm {
  color: var(--ui-destructive, #dc2626) !important;
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 13%, transparent) !important;
}

[data-plugin-id='community.task-runner'] .tr-src-make {
  color: var(--ui-info, #2563eb) !important;
  background: color-mix(in srgb, var(--ui-info, #2563eb) 13%, transparent) !important;
}

[data-plugin-id='community.task-runner'] .tr-src-python {
  color: var(--ui-success, #059669) !important;
  background: color-mix(in srgb, var(--ui-success, #059669) 13%, transparent) !important;
}

[data-plugin-id='community.task-runner'] .tr-src-cargo {
  color: var(--ui-warning, #d97706) !important;
  background: color-mix(in srgb, var(--ui-warning, #d97706) 13%, transparent) !important;
}

[data-plugin-id='community.task-runner'] .tr-src-custom {
  color: var(--ui-primary, #18181b) !important;
  background: color-mix(in srgb, var(--ui-primary, #18181b) 12%, transparent) !important;
}
`;var reduced_motion_default=`/**
 * @file Task Runner \u51CF\u5F31\u52A8\u6001\u6548\u679C\u8986\u76D6\u6837\u5F0F\uFF08\u5FC5\u987B\u4F4D\u4E8E\u6240\u6709\u7EC4\u4EF6\u6837\u5F0F\u4E4B\u540E\u4EE5\u4FDD\u8BC1\u5C42\u53E0\u4F18\u5148\u7EA7\uFF09\u3002
 * @implementation \u5728 prefers-reduced-motion: reduce \u4E0B\u7981\u7528\u65CB\u8F6C\u52A8\u753B\u4E0E\u8FC7\u6E21\u3002
 * @updated 2026-12-26
 */

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id='community.task-runner'] .tr-spin {
    animation: none;
  }

  [data-plugin-id='community.task-runner'] .tr-tab-btn,
  [data-plugin-id='community.task-runner'] .tr-filter-chip,
  [data-plugin-id='community.task-runner'] .tr-task-row,
  [data-plugin-id='community.task-runner'] .tr-row-icon-btn,
  [data-plugin-id='community.task-runner'] .tr-history-row,
  [data-plugin-id='community.task-runner'] .tr-status-btn {
    transition: none;
  }
}
`;function getStatusDisplay(status,exitCode){switch(status){case"running":return{label:"Running",tone:"running"};case"passed":return{label:"Passed",tone:"passed"};case"failed":return{label:exitCode!=null?`Failed (${exitCode})`:"Failed",tone:"failed"};case"stopped":return{label:"Stopped",tone:"stopped"};default:return{label:"Idle",tone:"idle"}}}function getSourceTone(source){switch(source){case"npm":case"make":case"python":case"cargo":case"custom":return source;default:return"custom"}}function formatDuration(ms){let n=Number(ms||0);if(!Number.isFinite(n)||n<=0)return"0ms";if(n<1e3)return`${Math.round(n)}ms`;if(n<6e4)return`${(n/1e3).toFixed(1)}s`;let m=Math.floor(n/6e4),s=Math.round(n%6e4/1e3);return`${m}m ${s}s`}function formatTime(iso){if(!iso)return"";try{return new Date(iso).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"})}catch{return String(iso).slice(11,19)}}function tailText(text,maxLines=80){let s=String(text||"");if(!s)return"";let lines=s.split(`
`);return lines.length>maxLines?lines.slice(-maxLines).join(`
`):s}function copyText(text){return typeof navigator<"u"&&navigator.clipboard?.writeText?navigator.clipboard.writeText(text):Promise.reject(new Error("Clipboard unavailable"))}import{jsx,jsxs}from"react/jsx-runtime";function HistoryListPane({runs,selectedRunId,onSelectRun,ui}){let{Badge}=ui;return jsx("div",{className:"tr-list-pane tr-list-pane-console tr-history-list",children:runs.length===0?jsx("div",{className:"tr-empty-hint",children:"No runs recorded yet."}):runs.map(run=>{let statusInfo=getStatusDisplay(run.status,run.exitCode),active=selectedRunId===run.runId;return jsxs("button",{type:"button",className:"tr-history-row","data-active":active,onClick:()=>onSelectRun(run.runId),children:[jsxs("div",{className:"tr-history-row-top",children:[jsx("span",{className:"tr-task-name tr-history-name",children:run.name}),jsx(Badge,{variant:"outline",className:`tr-status-badge tr-tone-${statusInfo.tone}`,children:statusInfo.label})]}),jsxs("div",{className:"tr-history-row-meta",children:[jsx("span",{children:formatTime(run.startedAt)}),jsx("span",{children:formatDuration(run.durationMs)})]})]},run.runId)})})}import{useEffect,useRef,useState}from"react";import{jsx as jsx2,jsxs as jsxs2}from"react/jsx-runtime";function OutputViewport({run,compact,onExpand,actions,ui,sdk}){let{Button,Badge}=ui,logRef=useRef(null),copyTimerRef=useRef(null),[copied,setCopied]=useState(!1),[liveElapsed,setLiveElapsed]=useState(0);useEffect(()=>()=>{copyTimerRef.current&&clearTimeout(copyTimerRef.current)},[]);let runId=run?.runId,runStatus=run?.status,runStartedAt=run?.startedAt,runDurationMs=run?.durationMs;useEffect(()=>{if(!runId||runStatus!=="running"){setLiveElapsed(runDurationMs||0);return}let startMs=(runStartedAt?Date.parse(runStartedAt):NaN)||Date.now(),update=()=>setLiveElapsed(Math.max(0,Date.now()-startMs));update();let timer=setInterval(update,250);return()=>clearInterval(timer)},[runId,runStatus,runStartedAt,runDurationMs]),useEffect(()=>{let el=logRef.current;el&&(el.scrollTop=el.scrollHeight)},[run?.runId,run?.output]);let buildErrorSummary=()=>{if(!run)return"";let tail=tailText(run.output,80)||"(no output)",exitPart=run.exitCode!==null&&run.exitCode!==void 0?` (exit code ${run.exitCode})`:"";return[`Task: ${run.name}`,`Command: ${run.command}`,`Status: ${run.status}${exitPart}`,`Duration: ${formatDuration(run.status==="running"?liveElapsed:run.durationMs)}`,"","```text",tail,"```"].join(`
`)},handleCopyError=()=>{if(!run)return;let payload=buildErrorSummary();copyText(payload).then(()=>{setCopied(!0),sdk.ui.toast({message:"Copied command, exit code & output tail to clipboard",tone:"success",durationMs:2e3}),copyTimerRef.current&&clearTimeout(copyTimerRef.current),copyTimerRef.current=setTimeout(()=>setCopied(!1),1600)}).catch(()=>{sdk.ui.toast({message:"Clipboard unavailable",tone:"error",durationMs:1800})})},handleSendToChat=async()=>{if(!run||!sdk.workbench?.chat)return;let text=`Please help diagnose this task output:

${buildErrorSummary()}`,res=await sdk.workbench.chat.insertToComposer({text,mode:"append",focus:!0});res.ok?sdk.ui.toast({message:"Inserted task output into chat composer",tone:"success",durationMs:2e3}):sdk.ui.toast({message:res.message||"Could not insert into chat composer",tone:"warning",durationMs:2200})},statusInfo=getStatusDisplay(run?.status,run?.exitCode),isRunning=run?.status==="running";return jsxs2("div",{className:"tr-output-pane",children:[jsxs2("div",{className:"tr-output-header",children:[jsxs2("div",{className:"tr-output-meta",children:[jsxs2(Badge,{variant:"outline",className:`tr-status-badge tr-tone-${statusInfo.tone}`,children:[statusInfo.tone==="running"&&jsx2(LoaderCircle,{size:10,className:"tr-spin","aria-hidden":"true"}),statusInfo.tone==="passed"&&jsx2(CircleCheck,{size:10,"aria-hidden":"true"}),statusInfo.tone==="failed"&&jsx2(CircleX,{size:10,"aria-hidden":"true"}),statusInfo.tone==="stopped"&&jsx2(Square,{size:9,"aria-hidden":"true"}),statusInfo.tone==="idle"&&jsx2(Clock,{size:10,"aria-hidden":"true"}),jsx2("span",{children:statusInfo.label})]}),run?jsx2("span",{className:"tr-run-title",title:run.command,children:run.name}):jsx2("span",{className:"tr-muted-label",children:"Select a task to run"}),run&&jsx2("span",{className:"tr-duration",children:formatDuration(isRunning?liveElapsed:run.durationMs)})]}),jsxs2("div",{className:"tr-output-actions",children:[isRunning&&run&&jsxs2(Button,{type:"button",variant:"destructive",size:"xs",className:"tr-compact-btn",onClick:()=>{actions.stopTask(run.runId)},title:"Stop running task",children:[jsx2(Square,{size:10,"aria-hidden":"true"}),jsx2("span",{children:"Stop"})]}),run&&jsxs2(Button,{type:"button",variant:"outline",size:"xs",className:"tr-compact-btn",onClick:()=>{actions.runTask({name:run.name,command:run.command})},title:`Rerun "${run.command}"`,children:[jsx2(RefreshCw,{size:11,"aria-hidden":"true"}),jsx2("span",{children:"Rerun"})]}),run&&sdk.workbench?.terminal.isAvailable()&&jsxs2(Button,{type:"button",variant:"outline",size:"xs",className:"tr-compact-btn",onClick:()=>{actions.runTask({name:run.name,command:run.command,mode:"workbench-terminal"})},title:"Run in built-in xterm Terminal",children:[jsx2(Terminal,{size:11,"aria-hidden":"true"}),jsx2("span",{children:"Terminal"})]}),run&&jsxs2(Button,{type:"button",variant:"outline",size:"xs",className:"tr-compact-btn",onClick:()=>{handleSendToChat()},title:"Insert command and output tail into chat composer",children:[jsx2(MessageSquarePlus,{size:11,"aria-hidden":"true"}),jsx2("span",{children:"Ask AI"})]}),run&&jsxs2(Button,{type:"button",variant:"outline",size:"xs",className:"tr-compact-btn",onClick:handleCopyError,title:"Copy command, exit code, and output tail to clipboard",children:[copied?jsx2(Check,{size:11,"aria-hidden":"true"}):jsx2(Copy,{size:11,"aria-hidden":"true"}),jsx2("span",{children:copied?"Copied":"Copy Error"})]}),compact&&onExpand&&jsx2(Button,{type:"button",variant:"ghost",size:"icon-xs",className:"tr-icon-action",onClick:onExpand,title:"Open full Task Runner Console","aria-label":"Open full Task Runner Console",children:jsx2(Maximize2,{size:12,"aria-hidden":"true"})})]})]}),run&&jsxs2("div",{className:"tr-command-line",title:run.command,children:["$ ",run.command]}),jsx2("pre",{ref:logRef,className:"tr-log",children:run?run.output||(isRunning?"Starting process\u2026":"(no output captured)"):"Click any discovered task on the left, or enter a custom command to run in a live PTY session."})]})}import{useMemo as useMemo2,useState as useState2}from"react";import{jsx as jsx3,jsxs as jsxs3}from"react/jsx-runtime";function TaskListPane({projectId,store,actions,ui,widthClass="tr-list-pane-drawer"}){let{Button,Badge,Input}=ui,[filter,setFilter]=useState2(""),[sourceFilter,setSourceFilter]=useState2("all"),[customCmd,setCustomCmd]=useState2(""),allTasks=useMemo2(()=>[...store.pinnedCommands,...store.tasks],[store.pinnedCommands,store.tasks]),availableSources=useMemo2(()=>{let set=new Set(["all"]);for(let t of allTasks)t.source&&set.add(t.source);return[...set]},[allTasks]),filteredTasks=useMemo2(()=>{let q=filter.trim().toLowerCase();return allTasks.filter(t=>sourceFilter!=="all"&&t.source!==sourceFilter?!1:q?String(t.name||"").toLowerCase().includes(q)||String(t.command||"").toLowerCase().includes(q)||String(t.source||"").toLowerCase().includes(q):!0)},[allTasks,filter,sourceFilter]),handleCustomSubmit=e=>{e.preventDefault();let cmd=customCmd.trim();cmd&&(actions.addPinnedCommand(projectId,cmd,cmd),actions.runTask({name:cmd,command:cmd}),setCustomCmd(""))},handlePinOnly=()=>{let cmd=customCmd.trim();cmd&&(actions.addPinnedCommand(projectId,cmd,cmd),setCustomCmd(""))};return jsxs3("div",{className:`tr-list-pane ${widthClass}`,children:[jsxs3("div",{className:"tr-toolbar-row",children:[jsx3(Input,{type:"text",className:"tr-compact-input",value:filter,onChange:e=>setFilter(e.target.value),placeholder:"Filter tasks by name or source...","aria-label":"Filter tasks"}),jsx3(Button,{type:"button",variant:"ghost",size:"icon-xs",className:"tr-icon-action",onClick:()=>{actions.refreshTasks()},title:"Rediscover workspace tasks","aria-label":"Rediscover workspace tasks",children:jsx3(RefreshCw,{size:12,className:store.discovering?"tr-spin":void 0,"aria-hidden":"true"})})]}),availableSources.length>2&&jsx3("div",{className:"tr-source-filters",children:availableSources.map(src=>jsx3("button",{type:"button",className:"tr-filter-chip","data-active":sourceFilter===src,onClick:()=>setSourceFilter(src),children:src==="all"?`All (${allTasks.length})`:src},src))}),jsxs3("form",{className:"tr-toolbar-row",onSubmit:handleCustomSubmit,children:[jsx3(Input,{type:"text",className:"tr-compact-input tr-mono-input",value:customCmd,onChange:e=>setCustomCmd(e.target.value),placeholder:"Custom command (Enter to pin & run)...","aria-label":"Custom command"}),jsx3(Button,{type:"button",variant:"ghost",size:"icon-xs",className:"tr-icon-action",onClick:handlePinOnly,title:"Pin custom command without running","aria-label":"Pin custom command",children:jsx3(Plus,{size:12,"aria-hidden":"true"})})]}),jsx3("div",{className:"tr-scroll-list",children:store.discovering&&allTasks.length===0?jsx3("div",{className:"tr-empty-hint",children:"Discovering tasks\u2026"}):filteredTasks.length===0?jsx3("div",{className:"tr-empty-hint",children:allTasks.length===0?"No package.json, Makefile, pyproject.toml, or Cargo.toml tasks found.":"No tasks match your filter."}):filteredTasks.map(task=>{let sourceTone=getSourceTone(task.source);return jsxs3("div",{className:"tr-task-row",role:"button",tabIndex:0,onClick:()=>{actions.runTask({name:task.name,command:task.command})},onKeyDown:e=>{(e.key==="Enter"||e.key===" ")&&(e.preventDefault(),actions.runTask({name:task.name,command:task.command}))},title:`${task.command}${task.detail?` \u2014 ${task.detail}`:""}`,children:[jsx3(Badge,{variant:"secondary",className:`tr-source-badge tr-src-${sourceTone}`,children:task.source}),jsx3("span",{className:"tr-task-name",children:task.name}),task.source==="custom"&&jsx3("button",{type:"button",className:"tr-row-icon-btn",title:"Remove pinned command","aria-label":`Remove pinned command ${task.name}`,onClick:e=>{e.stopPropagation(),actions.removePinnedCommand(projectId,task.command)},children:jsx3(X,{size:11,"aria-hidden":"true"})}),jsx3("button",{type:"button",className:"tr-row-icon-btn tr-play-btn",title:`Run ${task.name}`,"aria-label":`Run ${task.name}`,onClick:e=>{e.stopPropagation(),actions.runTask({name:task.name,command:task.command})},children:jsx3(Play,{size:11,"aria-hidden":"true"})})]},task.id)})})]})}import{useEffect as useEffect2,useState as useState3}from"react";var MAX_LOCAL_OUTPUT_CHARS=42e3,MAX_HISTORY_RUNS=20,MAX_PINNED_COMMANDS=20;function scopeKey(projectId){return projectId?`project:${projectId}`:"global"}function toErrorMessage(err){return err instanceof Error&&err.message?err.message:String(err??"Unknown error")}function createTaskStore(sdk){let storeListeners=new Set,state={projectId:null,tasks:[],discovering:!1,runs:[],activeRunId:null,selectedRunId:null,pinnedCommands:[],error:""},aliveGlobal=!0,projectGen=0,cleanupWorkerEvents=null;function emitStore(){for(let fn of storeListeners)fn()}function upsertRun(partial,options){if(!partial?.runId)return;let runId=partial.runId,idx=state.runs.findIndex(r=>r.runId===runId);if(idx>=0){let next=[...state.runs];next[idx]={...next[idx],...partial,runId},state.runs=next}else{let entry={runId,name:partial.name||partial.command||"Task",command:partial.command||"",status:partial.status||"running",exitCode:partial.exitCode??null,startedAt:partial.startedAt||new Date().toISOString(),durationMs:partial.durationMs||0,output:partial.output||""};state.runs=[entry,...state.runs].slice(0,MAX_HISTORY_RUNS),(options?.selectIfNew||!state.selectedRunId)&&(state.selectedRunId=entry.runId)}partial.status==="running"?state.activeRunId=runId:state.activeRunId===runId&&partial.status&&(state.activeRunId=null),emitStore()}function appendRunChunk(runId,chunk,meta){if(!runId||!chunk)return;let idx=state.runs.findIndex(r=>r.runId===runId);if(idx<0){upsertRun({runId,name:meta?.name||meta?.command||"Task",command:meta?.command||"",status:"running",output:chunk.slice(-MAX_LOCAL_OUTPUT_CHARS)},{selectIfNew:!0});return}let current=state.runs[idx],combined=(current.output||"")+chunk;combined.length>MAX_LOCAL_OUTPUT_CHARS&&(combined=combined.slice(-MAX_LOCAL_OUTPUT_CHARS));let next=[...state.runs];next[idx]={...current,output:combined},state.runs=next,emitStore()}async function refreshTasks(){let gen=projectGen;state.discovering=!0,emitStore();try{let res=await sdk.worker.call("tasks.discover",{});if(!aliveGlobal||gen!==projectGen)return;state.tasks=Array.isArray(res?.tasks)?res.tasks:[],state.error=""}catch(err){if(!aliveGlobal||gen!==projectGen)return;state.error=toErrorMessage(err)}finally{aliveGlobal&&gen===projectGen&&(state.discovering=!1,emitStore())}}async function refreshHistory(){let gen=projectGen;try{let res=await sdk.worker.call("tasks.history",{limit:MAX_HISTORY_RUNS});if(!aliveGlobal||gen!==projectGen)return;let runs=Array.isArray(res?.runs)?res.runs:[];state.runs=runs,state.activeRunId=res?.activeRunId??null,!state.selectedRunId&&runs.length>0&&(state.selectedRunId=runs[0].runId),emitStore()}catch{}}async function loadPinnedCommands(projectId){let gen=projectGen;try{let item=await sdk.storage.get("pinned-commands",scopeKey(projectId));if(!aliveGlobal||gen!==projectGen)return;let raw=item?.value,list=Array.isArray(raw)?raw.filter(x=>!!x&&typeof x=="object"&&typeof x.command=="string"&&x.command.trim().length>0):[];state.pinnedCommands=list,emitStore()}catch{if(!aliveGlobal||gen!==projectGen)return;state.pinnedCommands=[],emitStore()}}async function addPinnedCommand(projectId,commandText,labelText){let command=String(commandText||"").trim();if(!command)return;let name=String(labelText||command).trim(),next=[{id:`custom:${command}`,name,command,source:"custom",detail:"Pinned custom command"},...state.pinnedCommands.filter(c=>c.command!==command)].slice(0,MAX_PINNED_COMMANDS);state.pinnedCommands=next,emitStore();try{await sdk.storage.put("pinned-commands",next,scopeKey(projectId)),sdk.ui.toast({message:`Pinned "${name}"`,tone:"info",durationMs:1600})}catch{}}async function removePinnedCommand(projectId,command){let next=state.pinnedCommands.filter(c=>c.command!==command);state.pinnedCommands=next,emitStore();try{await sdk.storage.put("pinned-commands",next,scopeKey(projectId))}catch{}}async function runTask(spec){let cleanCmd=String(spec.command||"").trim();if(!cleanCmd)return;let cleanName=String(spec.name||cleanCmd).trim(),gen=projectGen;if(state.error="",emitStore(),spec.mode!=="background"&&sdk.workbench?.terminal.isAvailable()){let result=await sdk.workbench.terminal.runInTab({command:cleanCmd,title:cleanName.slice(0,128),reuseByTitle:!0,clearBeforeRun:!0,focus:!0});if(result.ok){sdk.ui.toast({message:result.data.reused?`Reused Terminal tab "${cleanName}"`:`Running "${cleanName}" in built-in Terminal`,tone:"info",durationMs:1800});return}if(result.reason==="limit-reached"){sdk.ui.toast({message:"Terminal tab limit reached; close a tab or run in background.",tone:"warning",durationMs:2600});return}if(result.reason==="aborted")return}try{let started=await sdk.worker.call("tasks.run",{name:cleanName,command:cleanCmd});if(!aliveGlobal||gen!==projectGen)return;started?.runId&&(upsertRun(started,{selectIfNew:!0}),state.selectedRunId=started.runId,emitStore(),typeof sdk.worker.openStream=="function"&&sdk.worker.openStream("stream.runTask",{runId:started.runId},{onChunk:()=>{},onEnd:finalRun=>{!aliveGlobal||gen!==projectGen||finalRun?.runId&&upsertRun(finalRun)},onError:()=>{}}).catch(()=>{}))}catch(err){if(!aliveGlobal||gen!==projectGen)return;state.error=toErrorMessage(err),emitStore(),sdk.ui.toast({message:state.error,tone:"error",durationMs:2600})}}async function stopTask(runId){let gen=projectGen;try{let res=await sdk.worker.call("tasks.stop",runId?{runId}:{});if(!aliveGlobal||gen!==projectGen)return;res?.run&&upsertRun(res.run)}catch(err){if(!aliveGlobal||gen!==projectGen)return;sdk.ui.toast({message:toErrorMessage(err),tone:"error",durationMs:2200})}}function selectRun(runId){state.selectedRunId=runId,emitStore()}function ensureProjectLoaded(projectId){let normalized=projectId||null;state.projectId!==normalized&&(projectGen+=1,state.projectId=normalized,state.tasks=[],state.runs=[],state.activeRunId=null,state.selectedRunId=null,state.pinnedCommands=[],state.error="",emitStore(),refreshTasks(),refreshHistory(),loadPinnedCommands(normalized))}sdk.worker.onEvent(evt=>{if(!(!aliveGlobal||!evt)){if(evt.event==="task.status"){let payload=evt.payload;payload?.runId&&upsertRun(payload,{selectIfNew:payload.status==="running"})}else if(evt.event==="task.output"){let payload=evt.payload;payload?.runId&&appendRunChunk(payload.runId,String(payload.chunk||""),{name:payload.name,command:payload.command})}}}).then(unsub=>{aliveGlobal?cleanupWorkerEvents=unsub:unsub?.()}).catch(()=>{});function useTaskStore(projectId){let[,setTick]=useState3(0);return useEffect2(()=>{let listener=()=>setTick(t=>t+1);return storeListeners.add(listener),ensureProjectLoaded(projectId),()=>{storeListeners.delete(listener)}},[projectId]),state}function dispose(){aliveGlobal=!1,cleanupWorkerEvents?.(),cleanupWorkerEvents=null,storeListeners.clear()}return{actions:{refreshTasks,refreshHistory,addPinnedCommand,removePinnedCommand,runTask,stopTask,selectRun},useTaskStore,dispose}}import{jsx as jsx4,jsxs as jsxs4}from"react/jsx-runtime";var stylesText=[styles_default,panes_default,output_default,reduced_motion_default].join(`

`),PLUGIN_ID="community.task-runner",STYLE_ATTR="data-atelier-plugin",cleanupStyles=null,activeStore=null;function injectStyles(){if(typeof document>"u")return()=>{};let selector=`style[${STYLE_ATTR}="${PLUGIN_ID}"]`,styleEl=document.head.querySelector(selector);return styleEl?styleEl.textContent=stylesText:(styleEl=document.createElement("style"),styleEl.setAttribute(STYLE_ATTR,PLUGIN_ID),styleEl.textContent=stylesText,document.head.appendChild(styleEl)),()=>{let existing=document.head.querySelector(selector);existing&&existing.remove()}}function activate(sdk){cleanupStyles=injectStyles();let storeController=createTaskStore(sdk);activeStore=storeController;let{actions,useTaskStore}=storeController,ui={Button:sdk.ui.components.Button,Badge:sdk.ui.components.Badge,Input:sdk.ui.components.Input},openConsoleSurface=()=>{sdk.ui.openSurface({surfaceId:"task-console",resourceKey:"task-console",title:"Task Runner"})};function TaskDrawerSlot({projectId}){let store=useTaskStore(projectId),selectedRun=store.runs.find(r=>r.runId===store.selectedRunId)||store.runs[0]||null;return jsxs4("div",{className:"tr-scope tr-drawer-root",children:[jsx4(TaskListPane,{projectId,store,actions,ui,widthClass:"tr-list-pane-drawer"}),jsx4(OutputViewport,{run:selectedRun,compact:!0,onExpand:openConsoleSurface,actions,ui,sdk})]})}function TaskStatusSlot({projectId}){let store=useTaskStore(projectId),latestRun=store.runs.find(r=>r.runId===store.activeRunId)||store.runs[0]||null,label="Tasks: Idle",tone="idle";return latestRun&&(latestRun.status==="running"?(label=`Running ${latestRun.name}\u2026`,tone="running"):latestRun.status==="passed"?(label=latestRun.name,tone="passed"):latestRun.status==="failed"?(label=latestRun.name,tone="failed"):latestRun.status==="stopped"&&(label=`Stopped ${latestRun.name}`,tone="stopped")),jsxs4("button",{type:"button",className:"tr-scope tr-status-btn","data-tone":tone,onClick:openConsoleSurface,title:latestRun?`Open Task Runner Console (${latestRun.command})`:"Open Task Runner Console",children:[tone==="running"&&jsx4(LoaderCircle,{size:12,className:"tr-spin","aria-hidden":"true"}),tone==="passed"&&jsx4(CircleCheck,{size:12,"aria-hidden":"true"}),tone==="failed"&&jsx4(CircleX,{size:12,"aria-hidden":"true"}),tone==="stopped"&&jsx4(Square,{size:10,"aria-hidden":"true"}),tone==="idle"&&jsx4(Terminal,{size:12,"aria-hidden":"true"}),jsx4("span",{className:"tr-status-label",children:label})]})}function TaskConsoleSurface({projectId}){let{Button}=ui,store=useTaskStore(projectId),[tab,setTab]=useState4("tasks"),selectedRun=store.runs.find(r=>r.runId===store.selectedRunId)||store.runs[0]||null;return jsxs4("div",{className:"tr-scope tr-console-root",children:[jsxs4("div",{className:"tr-console-topbar",children:[jsxs4("div",{className:"tr-tabs",role:"tablist","aria-label":"Task Runner Views",children:[jsxs4("button",{type:"button",role:"tab","aria-selected":tab==="tasks",className:"tr-tab-btn","data-active":tab==="tasks",onClick:()=>setTab("tasks"),children:[jsx4(Terminal,{size:12,"aria-hidden":"true"}),jsxs4("span",{children:["Tasks (",store.tasks.length+store.pinnedCommands.length,")"]})]}),jsxs4("button",{type:"button",role:"tab","aria-selected":tab==="history",className:"tr-tab-btn","data-active":tab==="history",onClick:()=>{setTab("history"),actions.refreshHistory()},children:[jsx4(Clock,{size:12,"aria-hidden":"true"}),jsxs4("span",{children:["History (",store.runs.length,")"]})]})]}),jsxs4(Button,{type:"button",variant:"outline",size:"xs",className:"tr-compact-btn",onClick:()=>{actions.refreshTasks(),actions.refreshHistory()},children:[jsx4(RefreshCw,{size:12,className:store.discovering?"tr-spin":void 0,"aria-hidden":"true"}),jsx4("span",{children:"Refresh"})]})]}),store.error&&jsx4("div",{className:"tr-error-banner",children:store.error}),jsxs4("div",{className:"tr-console-split",children:[tab==="tasks"?jsx4(TaskListPane,{projectId,store,actions,ui,widthClass:"tr-list-pane-console"}):jsx4(HistoryListPane,{runs:store.runs,selectedRunId:selectedRun?.runId??null,onSelectRun:actions.selectRun,ui}),jsx4(OutputViewport,{run:selectedRun,compact:!1,actions,ui,sdk})]})]})}function TerminalTasksSidebarSlot({projectId}){let store=useTaskStore(projectId);return jsx4("div",{className:"tr-scope flex min-h-0 flex-col",children:jsx4(TaskListPane,{projectId,store,actions,ui,widthClass:"w-full border-r-0"})})}sdk.ui.registerSlot({id:"terminal-tasks",slot:"terminal-sidebar",title:"Tasks",order:10,render:TerminalTasksSidebarSlot});function WorkbenchTasksPanelSlot({projectId}){let store=useTaskStore(projectId),selectedRun=store.runs.find(r=>r.runId===store.selectedRunId)||store.runs[0]||null;return jsxs4("div",{"data-plugin-id":PLUGIN_ID,className:"tr-scope tr-workbench-panel-root",children:[jsx4(TaskListPane,{projectId,store,actions,ui,widthClass:"tr-list-pane-panel"}),jsx4(OutputViewport,{run:selectedRun,compact:!0,onExpand:openConsoleSurface,actions,ui,sdk})]})}return sdk.ui.registerSlot({id:"workbench-tasks",slot:"ide-bottom-panel",title:"Tasks",label:"Tasks",icon:"clipboard-list",order:40,keepAlive:!0,projectScoped:!0,render:WorkbenchTasksPanelSlot}),sdk.ui.registerSlot({id:"task-drawer",slot:"bottom-drawer",title:"Task Runner",order:10,render:TaskDrawerSlot}),sdk.ui.registerSlot({id:"task-status",slot:"status-bar",order:25,render:TaskStatusSlot}),sdk.ui.registerSurface({id:"task-console",title:"Task Runner",singleton:!0,render:TaskConsoleSurface}),sdk.ui.registerCommand({id:"open-console",title:"Task Runner: Open Task & Test Console",titleZh:"\u4EFB\u52A1\u8FD0\u884C\u5668\uFF1A\u6253\u5F00\u4EFB\u52A1\u4E0E\u6D4B\u8BD5\u63A7\u5236\u53F0",description:"Discover and run project scripts, builds, and tests",descriptionZh:"\u53D1\u73B0\u5E76\u8FD0\u884C\u9879\u76EE\u811A\u672C\u3001\u6784\u5EFA\u547D\u4EE4\u4E0E\u6D4B\u8BD5\u4EFB\u52A1",run:()=>openConsoleSurface()}),()=>{storeController.dispose(),activeStore===storeController&&(activeStore=null),cleanupStyles?.(),cleanupStyles=null}}function deactivate(){activeStore?.dispose(),activeStore=null,cleanupStyles?.(),cleanupStyles=null}export{activate,deactivate};
