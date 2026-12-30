// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.
import{useEffect as useEffect2,useState as useState2}from"react";import{forwardRef as forwardRef2,createElement as createElement3}from"react";var toKebabCase=string=>string?.replace(/([a-z0-9])([A-Z])/g,"$1-$2").toLowerCase();function toLucideIconData(iconName,iconNode,aliases=[]){if(iconNode==null)throw new Error("[lucide]: iconNode is required when icon name is used");return{name:toKebabCase(iconName),size:24,node:iconNode,...aliases.length>0?{aliases}:{}}}var toCamelCase=string=>{let out="",upperNext=!1;for(let ch of string){if(ch==="-"||ch==="_"||ch<=" "){upperNext=out.length>0;continue}out.length===0?out+=ch.toLowerCase():out+=upperNext?ch.toUpperCase():ch,upperNext=!1}return out};var toPascalCase=string=>{let camelCase=toCamelCase(string);return camelCase.charAt(0).toUpperCase()+camelCase.slice(1)};import{forwardRef,createElement as createElement2}from"react";var mergeClasses=(...classes)=>{let tokens=new Set;for(let cls of classes)if(typeof cls=="string")for(let token of cls.split(/\s+/))token&&tokens.add(token);return[...tokens].join(" ")};var defaultAttributes={xmlns:"http://www.w3.org/2000/svg",width:24,height:24,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"};function isDefined(value){return value!=null}function buildLucideIconNode(icon,params={}){let attributeNames=params.attributeNames??{},getAttributeName=attributeName=>attributeNames[attributeName]??attributeName,viewBoxWidth=icon.size??icon.width??defaultAttributes.width,viewBoxHeight=icon.size??icon.height??defaultAttributes.height,aliasClassNames=icon.aliases?.filter(alias=>typeof alias=="string"&&alias.trim()!=="").map(alias=>`lucide-${alias}`)??[],iconClassNames=[...icon.name?[`lucide-${icon.name}`]:[],...aliasClassNames],classNamesFromClassName=params.className?.split(" ").filter(Boolean)??[],className=params.includeDefaultClasses===!1?mergeClasses(...classNamesFromClassName):mergeClasses("lucide",...iconClassNames,...classNamesFromClassName),calculatedStrokeWidth=params.absoluteStrokeWidth?Number(params.strokeWidth??defaultAttributes["stroke-width"])*Number(icon.size??icon.width??defaultAttributes.width)/Number(params.size??params.width??defaultAttributes.width):params.strokeWidth??defaultAttributes["stroke-width"];return["svg",{...Object.entries(defaultAttributes).reduce((attrs,[attrName,value])=>(attrs[getAttributeName(attrName)]=value,attrs),{}),..."color"in params&&params.color&&{[getAttributeName("stroke")]:params.color},..."size"in params&&isDefined(params.size)&&{[getAttributeName("width")]:params.size,[getAttributeName("height")]:params.size},..."width"in params&&isDefined(params.width)&&{[getAttributeName("width")]:params.width},..."height"in params&&isDefined(params.height)&&{[getAttributeName("height")]:params.height},[getAttributeName("stroke-width")]:calculatedStrokeWidth,...className&&{[getAttributeName("class")]:className},[getAttributeName("viewBox")]:`0 0 ${viewBoxWidth} ${viewBoxHeight}`,...params.hasA11yProp===!1?{[getAttributeName("aria-hidden")]:"true"}:{},..."attributes"in params&&params.attributes},icon.node.map(child=>{let[name,attrs,children]=child,nextAttrs=params.nonScalingStroke?{[getAttributeName("vector-effect")]:"non-scaling-stroke",...attrs}:attrs;return children?[name,nextAttrs,children]:[name,nextAttrs]})]}function buildLucideIconForReact(icon,params={}){return buildLucideIconNode(icon,{...params,attributeNames:{...params.attributeNames,class:"className","stroke-width":"strokeWidth","stroke-linecap":"strokeLinecap","stroke-linejoin":"strokeLinejoin","vector-effect":"vectorEffect"}})}var hasA11yProp=props=>{if(props==null||typeof props!="object")return!1;for(let prop in props)if(Object.prototype.hasOwnProperty.call(props,prop)&&(prop.startsWith("aria-")||prop==="role"||prop==="title")&&props[prop]!=null)return!0;return!1};import{createContext,useContext,useMemo,createElement}from"react";var LucideContext=createContext({});var useLucideContext=()=>useContext(LucideContext);var Icon=forwardRef(({color,size,width,height,strokeWidth,absoluteStrokeWidth,nonScalingStroke,className="",children,iconNode=[],icon={node:iconNode,aliases:[],size:24},...rest},ref)=>{let{size:contextSize=24,strokeWidth:contextStrokeWidth=2,absoluteStrokeWidth:contextAbsoluteStrokeWidth=!1,nonScalingStroke:contextNonScalingStroke=!1,color:contextColor="currentColor",className:contextClass=""}=useLucideContext()??{},hasAccessibleProp=!!children||hasA11yProp(rest),[name,svgAttributes,builtIconNode=[]]=buildLucideIconForReact(icon,{color:color??contextColor,width:width??size??contextSize,height:height??size??contextSize,strokeWidth:strokeWidth??contextStrokeWidth,absoluteStrokeWidth:absoluteStrokeWidth??contextAbsoluteStrokeWidth,nonScalingStroke:nonScalingStroke??contextNonScalingStroke,className:mergeClasses(contextClass,className),hasA11yProp:hasAccessibleProp,attributes:rest});return createElement2(name,{ref,...svgAttributes},[...builtIconNode.map(([tag,attrs])=>createElement2(tag,attrs)),...Array.isArray(children)?children:[children]])});function createLucideIcon(iconDataOrName,iconNode=[],aliases=[]){let iconData=typeof iconDataOrName=="string"?toLucideIconData(iconDataOrName,iconNode,aliases):iconDataOrName,Component=forwardRef2(({className,...props},ref)=>createElement3(Icon,{ref,icon:iconData,className,...props}));return iconData.name&&(Component.displayName=toPascalCase(iconData.name)),Component}var __iconData={name:"eye",size:24,node:[["path",{d:"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0",key:"1nclc0"}],["circle",{cx:"12",cy:"12",r:"3",key:"1v7zrd"}]]};__iconData.node;var Eye=createLucideIcon(__iconData);var __iconData2={name:"lock",size:24,node:[["rect",{width:"18",height:"11",x:"3",y:"11",rx:"2",ry:"2",key:"1w4ew1"}],["path",{d:"M7 11V7a5 5 0 0 1 10 0v4",key:"fwvmzm"}]]};__iconData2.node;var Lock=createLucideIcon(__iconData2);var __iconData3={name:"plus",size:24,node:[["path",{d:"M5 12h14",key:"1ays0h"}],["path",{d:"M12 5v14",key:"s699le"}]]};__iconData3.node;var Plus=createLucideIcon(__iconData3);var __iconData4={name:"refresh-cw",size:24,node:[["path",{d:"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",key:"v9h5vc"}],["path",{d:"M21 3v5h-5",key:"1q7to0"}],["path",{d:"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",key:"3uifl3"}],["path",{d:"M8 16H3v5",key:"1cv678"}]]};__iconData4.node;var RefreshCw=createLucideIcon(__iconData4);var __iconData5={name:"shield-check",size:24,node:[["path",{d:"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",key:"oel41y"}],["path",{d:"m9 12 2 2 4-4",key:"dzmm74"}]]};__iconData5.node;var ShieldCheck=createLucideIcon(__iconData5);var __iconData6={name:"shield-exclamation-point",size:24,node:[["path",{d:"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",key:"oel41y"}],["path",{d:"M12 8v4",key:"1got3b"}],["path",{d:"M12 16h.01",key:"1drbdi"}]],aliases:["shield-alert"]};__iconData6.node;var ShieldExclamationPoint=createLucideIcon(__iconData6);var __iconData7={name:"terminal",size:24,node:[["path",{d:"M12 19h8",key:"baeox8"}],["path",{d:"m4 17 6-6-6-6",key:"1yngyt"}]]};__iconData7.node;var Terminal=createLucideIcon(__iconData7);var __iconData8={name:"trash",size:24,node:[["path",{d:"M10 11v6",key:"nco0om"}],["path",{d:"M14 11v6",key:"outv1u"}],["path",{d:"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",key:"miytrc"}],["path",{d:"M3 6h18",key:"d0wm0j"}],["path",{d:"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",key:"e791ji"}]],aliases:["trash-2"]};__iconData8.node;var Trash=createLucideIcon(__iconData8);var __iconData9={name:"x",size:24,node:[["path",{d:"M18 6 6 18",key:"1bl5f8"}],["path",{d:"m6 6 12 12",key:"d8bk6v"}]]};__iconData9.node;var X=createLucideIcon(__iconData9);var styles_default=`/**
 * @file examples/plugins/agent-guard/src/client/styles.css
 * @implementation Agent Guard \u6839\u4F5C\u7528\u57DF\u3001\u63D2\u69FD\u63A7\u4EF6\u4E0E\u63A7\u5236\u53F0\u57FA\u7840\u5E03\u5C40\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

[data-plugin-id='community.agent-guard'] {
  --ag-radius: var(--radius-sm, 6px);
  --ag-bg: var(--ui-background);
  --ag-fg: var(--ui-foreground);
  --ag-card: var(--ui-card, var(--ui-background));
  --ag-muted: var(--ui-muted);
  --ag-muted-fg: var(--ui-muted-foreground);
  --ag-accent: var(--ui-accent);
  --ag-selected: var(--ui-selected);
  --ag-primary: var(--ui-primary);
  --ag-primary-fg: var(--ui-primary-foreground);
  --ag-border: var(--ui-border);
  --ag-success: var(--ui-success);
  --ag-warning: var(--ui-warning);
  --ag-destructive: var(--ui-destructive);
  --ag-info: var(--ui-info);
  --ag-font-body: var(--font-body, system-ui, -apple-system, sans-serif);
  --ag-font-mono: var(
    --font-mono,
    ui-monospace,
    SFMono-Regular,
    Menlo,
    Monaco,
    Consolas,
    monospace
  );

  color: var(--ag-fg);
  font-family: var(--ag-font-body);
}

/* \u2500\u2500 Slot Controls \u2500\u2500 */
[data-plugin-id='community.agent-guard'].ag-slot-row {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

[data-plugin-id='community.agent-guard'] .ag-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--ag-border);
  background: var(--ag-card);
  color: var(--ag-fg);
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.agent-guard'] .ag-pill-btn[data-mode='strict'] {
  color: var(--ag-destructive);
  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-destructive) 30%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-pill-btn[data-mode='standard'] {
  color: var(--ag-success);
  background: color-mix(in srgb, var(--ag-success) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-success) 30%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-pill-btn[data-mode='observe'] {
  color: var(--ag-warning);
  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-warning) 30%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-pill-btn:hover {
  filter: brightness(0.96);
}

[data-plugin-id='community.agent-guard'] .ag-status-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 6px;
  border: 1px solid transparent;
  border-radius: var(--ag-radius);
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

[data-plugin-id='community.agent-guard'] .ag-status-btn:hover {
  background: var(--ag-accent);
}

[data-plugin-id='community.agent-guard'] .ag-status-label {
  font-weight: 500;
}

[data-plugin-id='community.agent-guard'] .ag-status-sep {
  color: var(--ag-muted-fg);
}

[data-plugin-id='community.agent-guard'] .ag-status-count {
  font-family: var(--ag-font-mono);
  color: var(--ag-muted-fg);
}

[data-plugin-id='community.agent-guard'] .ag-status-count[data-alert='true'] {
  color: var(--ag-destructive);
  font-weight: 600;
}

/* \u2500\u2500 Tone Helpers \u2500\u2500 */
[data-plugin-id='community.agent-guard'] .ag-tone-strict {
  color: var(--ag-destructive);
}

[data-plugin-id='community.agent-guard'] .ag-tone-standard {
  color: var(--ag-success);
}

[data-plugin-id='community.agent-guard'] .ag-tone-observe {
  color: var(--ag-warning);
}

/* \u2500\u2500 Console Surface Layout \u2500\u2500 */
[data-plugin-id='community.agent-guard'].ag-console {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--ag-bg);
  overflow: hidden;
}

[data-plugin-id='community.agent-guard'] .ag-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--ag-border);
  background: var(--ag-sidebar, var(--ag-muted));
}

[data-plugin-id='community.agent-guard'] .ag-header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

[data-plugin-id='community.agent-guard'] .ag-header-icon {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border: 1px solid var(--ag-border);
}

[data-plugin-id='community.agent-guard'] .ag-header-icon[data-mode='strict'] {
  color: var(--ag-destructive);
  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-destructive) 30%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-header-icon[data-mode='standard'] {
  color: var(--ag-success);
  background: color-mix(in srgb, var(--ag-success) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-success) 30%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-header-icon[data-mode='observe'] {
  color: var(--ag-warning);
  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-warning) 30%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-header-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

[data-plugin-id='community.agent-guard'] .ag-header-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ag-fg);
}

[data-plugin-id='community.agent-guard'] .ag-header-stats {
  font-size: 11px;
  color: var(--ag-muted-fg);
  margin-top: 1px;
}

[data-plugin-id='community.agent-guard'] .ag-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

[data-plugin-id='community.agent-guard'] .ag-error-banner {
  padding: 8px 16px;
  font-size: 12px;
  color: var(--ag-destructive);
  background: color-mix(in srgb, var(--ag-destructive) 10%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--ag-destructive) 25%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
`;var controls_default=`/**
 * @file examples/plugins/agent-guard/src/client/styles/controls.css
 * @implementation Agent Guard \u5206\u6BB5\u63A7\u4EF6\u3001\u7B56\u7565\u5361\u7247\u4E0E\u4E25\u91CD\u7EA7\u522B\u5FBD\u7AE0\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Segmented Controls \u2500\u2500 */
[data-plugin-id='community.agent-guard'] .ag-segmented {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: var(--ag-muted);
  border: 1px solid var(--ag-border);
}

[data-plugin-id='community.agent-guard'] .ag-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-muted-fg);
  border-radius: calc(var(--ag-radius) - 1px);
  padding: 4px 9px;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.35;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.agent-guard'] .ag-seg-btn:hover {
  background: var(--ag-accent);
  color: var(--ag-fg);
}

[data-plugin-id='community.agent-guard'] .ag-seg-btn[data-active='true'] {
  background: var(--ag-selected);
  color: var(--ag-fg);
  border-color: color-mix(in srgb, var(--ag-primary) 28%, transparent);
  font-weight: 600;
}

[data-plugin-id='community.agent-guard'] .ag-seg-btn[data-active='true'][data-mode='strict'] {
  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-destructive) 30%, transparent);
  color: var(--ag-destructive);
}

[data-plugin-id='community.agent-guard'] .ag-seg-btn[data-active='true'][data-mode='standard'] {
  background: color-mix(in srgb, var(--ag-success) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-success) 30%, transparent);
  color: var(--ag-success);
}

[data-plugin-id='community.agent-guard'] .ag-seg-btn[data-active='true'][data-mode='observe'] {
  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-warning) 30%, transparent);
  color: var(--ag-warning);
}

/* \u2500\u2500 Cards & Sections \u2500\u2500 */
[data-plugin-id='community.agent-guard'] .ag-card {
  border: 1px solid var(--ag-border);
  border-radius: 8px;
  background: var(--ag-card);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

[data-plugin-id='community.agent-guard'] .ag-card-flush {
  padding: 0;
  gap: 0;
  overflow: hidden;
}

[data-plugin-id='community.agent-guard'] .ag-mode-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

[data-plugin-id='community.agent-guard'] .ag-section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ag-fg);
}

[data-plugin-id='community.agent-guard'] .ag-section-desc {
  font-size: 11.5px;
  color: var(--ag-muted-fg);
  margin-top: 2px;
  line-height: 1.45;
}

[data-plugin-id='community.agent-guard'] .ag-rules-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

[data-plugin-id='community.agent-guard'] .ag-rules-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}

[data-plugin-id='community.agent-guard'] .ag-eyebrow {
  font-size: 11px;
  font-weight: 600;
  color: var(--ag-muted-fg);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

[data-plugin-id='community.agent-guard'] .ag-rules-hint {
  font-size: 11px;
  color: var(--ag-muted-fg);
}

[data-plugin-id='community.agent-guard'] .ag-rules-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 10px;
}

[data-plugin-id='community.agent-guard'] .ag-rule-card {
  gap: 8px;
  transition: opacity 120ms ease;
}

[data-plugin-id='community.agent-guard'] .ag-rule-card[data-inactive='true'] {
  opacity: 0.65;
}

[data-plugin-id='community.agent-guard'] .ag-rule-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

[data-plugin-id='community.agent-guard'] .ag-rule-meta {
  min-width: 0;
  flex: 1;
}

[data-plugin-id='community.agent-guard'] .ag-rule-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

[data-plugin-id='community.agent-guard'] .ag-rule-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ag-fg);
}

[data-plugin-id='community.agent-guard'] .ag-rule-desc {
  font-size: 11.5px;
  color: var(--ag-muted-fg);
  margin-top: 4px;
  line-height: 1.45;
}

[data-plugin-id='community.agent-guard'] .ag-rule-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--ag-border);
  font-size: 11px;
  font-family: var(--ag-font-mono);
  color: var(--ag-muted-fg);
}

[data-plugin-id='community.agent-guard'] .ag-rule-pattern {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id='community.agent-guard'] .ag-rule-id {
  flex-shrink: 0;
  opacity: 0.8;
}

/* \u2500\u2500 Badges \u2500\u2500 */
[data-plugin-id='community.agent-guard'] .ag-mode-badge[data-mode='strict'] {
  color: var(--ag-destructive);
  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-destructive) 30%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-mode-badge[data-mode='standard'] {
  color: var(--ag-success);
  background: color-mix(in srgb, var(--ag-success) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-success) 30%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-mode-badge[data-mode='observe'] {
  color: var(--ag-warning);
  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);
  border-color: color-mix(in srgb, var(--ag-warning) 30%, transparent);
}

[data-plugin-id='community.agent-guard'] .ag-severity-badge[data-severity='critical'] {
  color: var(--ag-destructive);
  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);
  border-color: transparent;
}

[data-plugin-id='community.agent-guard'] .ag-severity-badge[data-severity='high'] {
  color: var(--ag-warning);
  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);
  border-color: transparent;
}

[data-plugin-id='community.agent-guard'] .ag-severity-badge[data-severity='medium'],
[data-plugin-id='community.agent-guard'] .ag-severity-badge[data-severity='low'] {
  color: var(--ag-info);
  background: color-mix(in srgb, var(--ag-info) 12%, transparent);
  border-color: transparent;
}

[data-plugin-id='community.agent-guard'] .ag-count-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 0 5px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
  background: var(--ag-accent);
  color: var(--ag-muted-fg);
}

[data-plugin-id='community.agent-guard'] .ag-count-pill[data-alert='true'] {
  background: color-mix(in srgb, var(--ag-destructive) 14%, transparent);
  color: var(--ag-destructive);
}

[data-plugin-id='community.agent-guard'] .ag-status-badge[data-status='blocked'] {
  color: var(--ag-destructive);
  background: color-mix(in srgb, var(--ag-destructive) 14%, transparent);
  border-color: transparent;
}

[data-plugin-id='community.agent-guard'] .ag-status-badge[data-status='observed'] {
  color: var(--ag-warning);
  background: color-mix(in srgb, var(--ag-warning) 14%, transparent);
  border-color: transparent;
}

[data-plugin-id='community.agent-guard'] .ag-status-badge[data-status='allowed'] {
  color: var(--ag-success);
  background: color-mix(in srgb, var(--ag-success) 14%, transparent);
  border-color: transparent;
}

[data-plugin-id='community.agent-guard'] .ag-rule-chip {
  font-family: var(--ag-font-mono);
  margin-right: 6px;
}
`;var audit_default=`/**
 * @file examples/plugins/agent-guard/src/client/styles/audit.css
 * @implementation Agent Guard \u81EA\u5B9A\u4E49\u53D7\u4FDD\u62A4\u8DEF\u5F84\u4E0E\u5BA1\u8BA1\u65E5\u5FD7\u5217\u8868\u6837\u5F0F\u3002
 * @updated 2026-12-26
 */

/* \u2500\u2500 Custom Protected Paths \u2500\u2500 */
[data-plugin-id='community.agent-guard'] .ag-path-form {
  display: flex;
  align-items: center;
  gap: 8px;
}

[data-plugin-id='community.agent-guard'] .ag-path-input {
  flex: 1;
  min-width: 0;
}

[data-plugin-id='community.agent-guard'] .ag-path-empty {
  font-size: 11.5px;
  color: var(--ag-muted-fg);
  padding: 2px 0;
}

[data-plugin-id='community.agent-guard'] .ag-path-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

[data-plugin-id='community.agent-guard'] .ag-path-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px 3px 8px;
  border-radius: var(--ag-radius);
  border: 1px solid var(--ag-border);
  background: var(--ag-muted);
  color: var(--ag-fg);
  font-size: 11.5px;
  font-family: var(--ag-font-mono);
}

[data-plugin-id='community.agent-guard'] .ag-path-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ag-muted-fg);
  cursor: pointer;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

[data-plugin-id='community.agent-guard'] .ag-path-remove:hover {
  background: var(--ag-accent);
  color: var(--ag-fg);
}

/* \u2500\u2500 Audit Log \u2500\u2500 */
[data-plugin-id='community.agent-guard'] .ag-audit-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

[data-plugin-id='community.agent-guard'] .ag-audit-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

[data-plugin-id='community.agent-guard'] .ag-audit-empty {
  padding: 32px 16px;
  text-align: center;
  color: var(--ag-muted-fg);
  font-size: 12px;
}

[data-plugin-id='community.agent-guard'] .ag-table-scroll {
  overflow-x: auto;
}

[data-plugin-id='community.agent-guard'] .ag-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

[data-plugin-id='community.agent-guard'] .ag-table th {
  text-align: left;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--ag-muted-fg);
  padding: 8px 10px;
  border-bottom: 1px solid var(--ag-border);
  background: var(--ag-muted);
}

[data-plugin-id='community.agent-guard'] .ag-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--ag-border);
  vertical-align: top;
}

[data-plugin-id='community.agent-guard'] .ag-table tr:last-child td {
  border-bottom: none;
}

[data-plugin-id='community.agent-guard'] .ag-table tbody tr:hover {
  background: var(--ag-accent);
}

[data-plugin-id='community.agent-guard'] .ag-col-time {
  width: 92px;
}

[data-plugin-id='community.agent-guard'] .ag-col-tool {
  width: 160px;
}

[data-plugin-id='community.agent-guard'] .ag-col-status {
  width: 96px;
}

[data-plugin-id='community.agent-guard'] .ag-cell-time {
  font-family: var(--ag-font-mono);
  font-size: 11px;
  color: var(--ag-muted-fg);
  white-space: nowrap;
}

[data-plugin-id='community.agent-guard'] .ag-tool-name {
  font-family: var(--ag-font-mono);
  font-weight: 600;
  font-size: 11.5px;
  color: var(--ag-fg);
}

[data-plugin-id='community.agent-guard'] .ag-tool-preview {
  font-size: 10.5px;
  color: var(--ag-muted-fg);
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
}

[data-plugin-id='community.agent-guard'] .ag-reason-text {
  font-size: 12px;
  color: var(--ag-fg);
}
`;import{useCallback,useEffect,useMemo as useMemo2,useState}from"react";var PLUGIN_ID="community.agent-guard",STYLE_ATTR="data-atelier-plugin",STORAGE_KEY="guard-policy",MODE_ORDER=["standard","strict","observe"],CONSOLE_MODE_ORDER=["strict","standard","observe"],MODE_META={strict:{label:"Strict",shortLabel:"Strict",description:"Enforces all standard rules plus strict shell rules (blocks curl|sh pipes and chmod 777)."},standard:{label:"Standard",shortLabel:"Standard",description:"Blocks destructive deletes, git force pushes, hard resets, secret file writes, and custom protected paths."},observe:{label:"Observe",shortLabel:"Observe",description:"Audit-only mode: allows all tool calls while logging what would have been blocked."}};function isGuardMode(value){return value==="strict"||value==="standard"||value==="observe"}function formatAuditTime(iso){if(!iso)return"\u2014";try{return new Date(iso).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"})}catch{return String(iso)}}import{jsx}from"react/jsx-runtime";var registeredTooltip=null;function setPluginHostTooltip(sdk){registeredTooltip=sdk.ui.components.Tooltip}function clearPluginHostTooltip(){registeredTooltip=null}function HostTooltip(props){let Tooltip=registeredTooltip;return Tooltip?jsx(Tooltip,{...props}):props.children}import{Fragment,jsx as jsx2,jsxs}from"react/jsx-runtime";function ModeIcon({mode,size=13,className}){return mode==="strict"?jsx2(ShieldExclamationPoint,{size,className,"aria-hidden":"true"}):mode==="observe"?jsx2(Eye,{size,className,"aria-hidden":"true"}):jsx2(ShieldCheck,{size,className,"aria-hidden":"true"})}function AuditConsoleSurface({sdk,snap,actions,refreshSeq}){let[activeTab,setActiveTab]=useState("policy"),[auditFilter,setAuditFilter]=useState("all"),[newPath,setNewPath]=useState(""),HostButton=sdk.ui.components.Button,HostBadge=sdk.ui.components.Badge,HostInput=sdk.ui.components.Input,HostSwitch=sdk.ui.components.Switch;useEffect(()=>{actions.refreshFromWorker()},[actions,refreshSeq]);let meta=MODE_META[snap.mode]??MODE_META.standard,filteredAudit=useMemo2(()=>auditFilter==="blocked"?snap.auditEntries.filter(entry=>entry.status==="blocked"):auditFilter==="allowed"?snap.auditEntries.filter(entry=>entry.status==="allowed"):snap.auditEntries,[snap.auditEntries,auditFilter]),blockedTotal=useMemo2(()=>snap.auditEntries.filter(entry=>entry.status==="blocked").length,[snap.auditEntries]),allowedTotal=useMemo2(()=>snap.auditEntries.filter(entry=>entry.status==="allowed").length,[snap.auditEntries]),handleAddPath=useCallback(event=>{event?.preventDefault();let trimmed=newPath.trim();if(trimmed){if(snap.customBlockedPaths.includes(trimmed)){setNewPath("");return}actions.setCustomPaths([...snap.customBlockedPaths,trimmed]),setNewPath("")}},[actions,newPath,snap.customBlockedPaths]),handleRemovePath=useCallback(target=>{actions.setCustomPaths(snap.customBlockedPaths.filter(p=>p!==target))},[actions,snap.customBlockedPaths]),filterItems=[{key:"all",label:`All (${snap.auditEntries.length})`},{key:"blocked",label:`Blocked (${blockedTotal})`},{key:"allowed",label:`Allowed (${allowedTotal})`}];return jsxs("div",{"data-plugin-id":PLUGIN_ID,className:"ag-console",children:[jsxs("div",{className:"ag-header",children:[jsxs("div",{className:"ag-header-left",children:[jsx2("div",{className:"ag-header-icon","data-mode":snap.mode,children:jsx2(ModeIcon,{mode:snap.mode,size:16})}),jsxs("div",{children:[jsxs("div",{className:"ag-header-title-row",children:[jsx2("span",{className:"ag-header-title",children:"Agent Guard Console"}),jsx2(HostBadge,{variant:"outline",className:"ag-mode-badge","data-mode":snap.mode,children:meta.label})]}),jsx2("div",{className:"ag-header-stats",children:`${snap.stats.totalChecks} checked \xB7 ${snap.stats.blockedCount} blocked \xB7 ${snap.stats.allowedCount} allowed \xB7 ${snap.stats.runsCompleted} run(s)`})]})]}),jsxs("div",{className:"ag-header-actions",children:[jsxs("div",{className:"ag-segmented",children:[jsxs("button",{type:"button",className:"ag-seg-btn","data-active":activeTab==="policy",onClick:()=>setActiveTab("policy"),children:[jsx2(Lock,{size:12,"aria-hidden":"true"}),jsx2("span",{children:"Policy & Rules"})]}),jsxs("button",{type:"button",className:"ag-seg-btn","data-active":activeTab==="audit",onClick:()=>setActiveTab("audit"),children:[jsx2(Terminal,{size:12,"aria-hidden":"true"}),jsx2("span",{children:"Audit Log"}),snap.auditEntries.length>0&&jsx2("span",{className:"ag-count-pill","data-alert":blockedTotal>0,children:snap.auditEntries.length})]})]}),jsx2(HostButton,{type:"button",variant:"ghost",size:"icon-xs",title:"Refresh from worker","aria-label":"Refresh from worker",onClick:()=>{actions.refreshFromWorker()},children:jsx2(RefreshCw,{size:13,"aria-hidden":"true"})})]})]}),snap.error&&jsx2("div",{className:"ag-error-banner",children:snap.error}),jsx2("div",{className:"ag-body",children:activeTab==="policy"?jsxs(Fragment,{children:[jsx2("div",{className:"ag-card",children:jsxs("div",{className:"ag-mode-row",children:[jsxs("div",{children:[jsx2("div",{className:"ag-section-title",children:"Enforcement Mode"}),jsx2("div",{className:"ag-section-desc",children:meta.description})]}),jsx2("div",{className:"ag-segmented",children:CONSOLE_MODE_ORDER.map(modeKey=>{let m=MODE_META[modeKey],isCurrent=snap.mode===modeKey;return jsxs("button",{type:"button",className:"ag-seg-btn","data-active":isCurrent,"data-mode":modeKey,onClick:()=>{actions.setMode(modeKey,!0)},children:[jsx2(ModeIcon,{mode:modeKey,size:12}),jsx2("span",{children:m.label})]},modeKey)})})]})}),jsxs("div",{className:"ag-rules-section",children:[jsxs("div",{className:"ag-rules-header",children:[jsx2("span",{className:"ag-eyebrow",children:"Built-in Protection Rules"}),jsx2("span",{className:"ag-rules-hint",children:"Evaluated on fail-closed beforeToolCall hook"})]}),jsx2("div",{className:"ag-rules-grid",children:snap.rules.map(rule=>{let inactiveInMode=rule.strictOnly&&snap.mode!=="strict",severityKey=rule.severity==="critical"||rule.severity==="high"?rule.severity:"medium";return jsxs("div",{className:"ag-card ag-rule-card","data-inactive":!rule.enabled||inactiveInMode,children:[jsxs("div",{className:"ag-rule-top",children:[jsxs("div",{className:"ag-rule-meta",children:[jsxs("div",{className:"ag-rule-title-row",children:[jsx2("span",{className:"ag-rule-title",children:rule.title}),jsx2(HostBadge,{variant:"secondary",className:"ag-severity-badge","data-severity":severityKey,children:rule.severity}),rule.strictOnly&&jsx2(HostBadge,{variant:"outline",children:"Strict only"})]}),jsx2("div",{className:"ag-rule-desc",children:rule.description})]}),jsx2(HostSwitch,{checked:!!rule.enabled,"aria-label":`Toggle ${rule.title}`,onCheckedChange:checked=>{actions.toggleRule(rule.id,checked)}})]}),jsxs("div",{className:"ag-rule-footer",children:[jsx2("span",{className:"ag-rule-pattern",children:rule.patternSummary}),jsx2("span",{className:"ag-rule-id",children:rule.id})]})]},rule.id)})})]}),jsxs("div",{className:"ag-card",children:[jsxs("div",{children:[jsx2("div",{className:"ag-section-title",children:"Custom Protected Paths"}),jsx2("div",{className:"ag-section-desc",children:"Add file paths, directory prefixes, or glob patterns (e.g. secrets/, *.prod.json, infra/terraform.tfstate) to block writes and shell mutations."})]}),jsxs("form",{className:"ag-path-form",onSubmit:handleAddPath,children:[jsx2(HostInput,{type:"text",className:"ag-path-input",value:newPath,"aria-label":"Custom protected path pattern",onChange:e=>setNewPath(e.target.value),placeholder:"e.g. secrets/, *.prod.json, config/keys/*"}),jsxs(HostButton,{type:"submit",size:"sm",disabled:!newPath.trim(),children:[jsx2(Plus,{size:13,"aria-hidden":"true"}),jsx2("span",{children:"Add"})]})]}),snap.customBlockedPaths.length===0?jsx2("div",{className:"ag-path-empty",children:"No custom protected paths configured yet."}):jsx2("div",{className:"ag-path-list",children:snap.customBlockedPaths.map(pattern=>jsxs("span",{className:"ag-path-tag",children:[jsx2(Lock,{size:11,"aria-hidden":"true"}),jsx2("span",{children:pattern}),jsx2(HostTooltip,{content:`Remove ${pattern}`,children:jsx2("button",{type:"button",className:"ag-path-remove","aria-label":`Remove ${pattern}`,onClick:()=>handleRemovePath(pattern),children:jsx2(X,{size:11,"aria-hidden":"true"})})})]},pattern))})]})]}):jsxs("div",{className:"ag-audit-section",children:[jsxs("div",{className:"ag-audit-toolbar",children:[jsx2("div",{className:"ag-segmented",children:filterItems.map(item=>jsx2("button",{type:"button",className:"ag-seg-btn","data-active":auditFilter===item.key,onClick:()=>setAuditFilter(item.key),children:item.label},item.key))}),jsxs(HostButton,{type:"button",variant:"outline",size:"xs",onClick:()=>{actions.clearAudit()},disabled:snap.auditEntries.length===0,children:[jsx2(Trash,{size:12,"aria-hidden":"true"}),jsx2("span",{children:"Clear Log"})]})]}),jsx2("div",{className:"ag-card ag-card-flush",children:filteredAudit.length===0?jsx2("div",{className:"ag-audit-empty",children:snap.auditEntries.length===0?"No tool calls audited yet. Events appear here in real time as agents run.":"No audit entries match the selected filter."}):jsx2("div",{className:"ag-table-scroll",children:jsxs("table",{className:"ag-table",children:[jsx2("thead",{children:jsxs("tr",{children:[jsx2("th",{className:"ag-col-time",children:"Time"}),jsx2("th",{className:"ag-col-tool",children:"Tool"}),jsx2("th",{children:"Rule / Reason"}),jsx2("th",{className:"ag-col-status",children:"Status"})]})}),jsx2("tbody",{children:filteredAudit.map(entry=>{let isBlocked=entry.status==="blocked",isObservedMatch=!isBlocked&&!!entry.observedMatch,statusKey=isBlocked?"blocked":isObservedMatch?"observed":"allowed",statusLabel=isBlocked?"Blocked":isObservedMatch?"Observed":"Allowed";return jsxs("tr",{children:[jsx2("td",{className:"ag-cell-time",children:formatAuditTime(entry.timestamp)}),jsxs("td",{children:[jsx2("div",{className:"ag-tool-name",children:entry.toolName}),entry.targetPreview&&jsx2(HostTooltip,{content:entry.targetPreview,children:jsx2("div",{className:"ag-tool-preview",children:entry.targetPreview})})]}),jsxs("td",{children:[entry.ruleId&&jsx2(HostBadge,{variant:"outline",className:"ag-rule-chip",children:entry.ruleId}),jsx2("span",{className:"ag-reason-text",children:entry.reason||"\u2014"})]}),jsx2("td",{children:jsx2(HostBadge,{variant:"secondary",className:"ag-status-badge","data-status":statusKey,children:statusLabel})})]},entry.id)})})]})})})]})})]})}import{jsx as jsx3,jsxs as jsxs2}from"react/jsx-runtime";var stylesText=[styles_default,controls_default,audit_default].join(`

`);function injectStyles(){if(typeof document>"u")return()=>{};let selector=`style[${STYLE_ATTR}="${PLUGIN_ID}"]`,styleEl=document.head.querySelector(selector);return styleEl||(styleEl=document.createElement("style"),styleEl.setAttribute(STYLE_ATTR,PLUGIN_ID),styleEl.textContent=stylesText,document.head.appendChild(styleEl)),()=>{document.head.querySelector(selector)?.remove()}}var cleanupStyles=null,cleanupDisposables=[];function activate(sdk){setPluginHostTooltip(sdk),cleanupStyles=injectStyles(),cleanupDisposables=[];let listeners=new Set,store={mode:"standard",rules:[],customBlockedPaths:[],stats:{totalChecks:0,blockedCount:0,allowedCount:0,observedCount:0,afterToolCount:0,runsCompleted:0,lastEventAt:null},auditEntries:[],loading:!0,error:""};function createSnapshot(){return{mode:store.mode,rules:store.rules,customBlockedPaths:store.customBlockedPaths,stats:{...store.stats},auditEntries:store.auditEntries,loading:store.loading,error:store.error}}function notify(){let snapshot=createSnapshot();for(let fn of listeners)fn(snapshot)}function scopeKey(projectId){return projectId?`project:${projectId}`:"global"}function applyPolicySnapshot(policy){!policy||typeof policy!="object"||(isGuardMode(policy.mode)&&(store.mode=policy.mode),Array.isArray(policy.rules)&&(store.rules=policy.rules),Array.isArray(policy.customBlockedPaths)&&(store.customBlockedPaths=policy.customBlockedPaths),policy.stats&&typeof policy.stats=="object"&&(store.stats={...store.stats,...policy.stats}))}async function persistPolicy(projectId){let scope=scopeKey(projectId??sdk.context.getActiveProjectId()),ruleStates={};for(let rule of store.rules)rule?.id&&(ruleStates[rule.id]=!!rule.enabled);try{await sdk.storage.put(STORAGE_KEY,{mode:store.mode,ruleStates,customBlockedPaths:store.customBlockedPaths},scope)}catch{}}async function refreshFromWorker(projectId){let pid=projectId??sdk.context.getActiveProjectId(),callOpts=pid?{projectId:pid}:void 0;try{let[policy,audit]=await Promise.all([sdk.worker.call("policy.get",{},callOpts),sdk.worker.call("audit.list",{filter:"all",limit:200},callOpts)]);applyPolicySnapshot(policy),Array.isArray(audit?.entries)&&(store.auditEntries=audit.entries),audit?.stats&&typeof audit.stats=="object"&&(store.stats={...store.stats,...audit.stats}),store.error=""}catch(err){store.error=err instanceof Error?err.message:String(err)}finally{store.loading=!1,notify()}}async function hydrateAndSync(projectId){let pid=projectId??sdk.context.getActiveProjectId(),scope=scopeKey(pid),callOpts=pid?{projectId:pid}:void 0;try{let saved=await sdk.storage.get(STORAGE_KEY,scope),val=saved?.value&&typeof saved.value=="object"?saved.value:null;if(val){if(isGuardMode(val.mode)&&await sdk.worker.call("policy.setMode",{mode:val.mode},callOpts),val.ruleStates&&typeof val.ruleStates=="object"){for(let[ruleId,enabled]of Object.entries(val.ruleStates))if(typeof enabled=="boolean")try{await sdk.worker.call("policy.toggleRule",{ruleId,enabled},callOpts)}catch{}}Array.isArray(val.customBlockedPaths)&&await sdk.worker.call("policy.setCustomPaths",{paths:val.customBlockedPaths.filter(p=>typeof p=="string")},callOpts)}}catch{}await refreshFromWorker(pid)}async function setMode(nextMode,showToast=!1){let pid=sdk.context.getActiveProjectId(),callOpts=pid?{projectId:pid}:void 0;try{let policy=await sdk.worker.call("policy.setMode",{mode:nextMode},callOpts);if(applyPolicySnapshot(policy),store.error="",notify(),await persistPolicy(pid),showToast){let meta=MODE_META[nextMode]??MODE_META.standard;sdk.ui.toast({message:`Agent Guard: ${meta.label} mode`,detail:meta.description,tone:nextMode==="strict"?"warning":nextMode==="observe"?"info":"success",durationMs:2200})}}catch(err){store.error=err instanceof Error?err.message:String(err),notify(),sdk.ui.toast({message:"Failed to update Agent Guard mode",detail:store.error,tone:"error",durationMs:2600})}}async function cycleMode(){let idx=MODE_ORDER.indexOf(store.mode),nextMode=MODE_ORDER[(idx+1)%MODE_ORDER.length]??"standard";await setMode(nextMode,!0)}async function toggleRule(ruleId,enabled){let pid=sdk.context.getActiveProjectId(),callOpts=pid?{projectId:pid}:void 0;try{let policy=await sdk.worker.call("policy.toggleRule",{ruleId,enabled},callOpts);applyPolicySnapshot(policy),store.error="",notify(),await persistPolicy(pid)}catch(err){store.error=err instanceof Error?err.message:String(err),notify()}}async function setCustomPaths(paths){let pid=sdk.context.getActiveProjectId(),callOpts=pid?{projectId:pid}:void 0;try{let policy=await sdk.worker.call("policy.setCustomPaths",{paths},callOpts);applyPolicySnapshot(policy),store.error="",notify(),await persistPolicy(pid)}catch(err){store.error=err instanceof Error?err.message:String(err),notify()}}async function clearAudit(){let pid=sdk.context.getActiveProjectId(),callOpts=pid?{projectId:pid}:void 0;try{let res=await sdk.worker.call("audit.clear",{},callOpts);store.auditEntries=[],res?.stats&&(store.stats={...store.stats,...res.stats}),store.error="",notify(),sdk.ui.toast({message:"Agent Guard audit log cleared",tone:"info",durationMs:1800})}catch(err){store.error=err instanceof Error?err.message:String(err),notify()}}function openAuditConsole(){sdk.ui.openSurface({surfaceId:"audit-console",resourceKey:"audit-console",title:"Agent Guard Console"})}let actions={refreshFromWorker,setMode,toggleRule,setCustomPaths,clearAudit};function useGuardState(){let[snap,setSnap]=useState2(()=>createSnapshot());return useEffect2(()=>(listeners.add(setSnap),()=>{listeners.delete(setSnap)}),[]),snap}let unsubWorkerEvent=null,active=!0;function subscribeWorkerEvents(projectId){unsubWorkerEvent?.(),unsubWorkerEvent=null;let opts=projectId?{projectId}:void 0;sdk.worker.onEvent(evt=>{active&&evt?.event==="guard.updated"&&refreshFromWorker(projectId)},opts).then(fn=>{active?unsubWorkerEvent=fn:fn?.()}).catch(()=>{})}let initialProjectId=sdk.context.getActiveProjectId();hydrateAndSync(initialProjectId),subscribeWorkerEvents(initialProjectId);let unsubProject=sdk.context.onActiveProjectChange(nextProjectId=>{hydrateAndSync(nextProjectId),subscribeWorkerEvents(nextProjectId)});cleanupDisposables.push(unsubProject),cleanupDisposables.push(()=>{active=!1,unsubWorkerEvent?.(),unsubWorkerEvent=null});let HostButton=sdk.ui.components.Button;function GuardModeToggleSlot(_props){let snap=useGuardState(),meta=MODE_META[snap.mode]??MODE_META.standard;return jsxs2("div",{"data-plugin-id":PLUGIN_ID,className:"ag-slot-row",children:[jsx3(HostTooltip,{content:`Agent Guard (${meta.label}) \u2014 click to cycle mode`,children:jsxs2("button",{type:"button",className:"ag-pill-btn","data-mode":snap.mode,onClick:()=>{cycleMode()},children:[jsx3(ModeIcon,{mode:snap.mode,size:12}),jsx3("span",{children:`Guard: ${meta.shortLabel}`})]})}),jsx3(HostButton,{type:"button",variant:"ghost",size:"icon-xs",onClick:openAuditConsole,title:"Open Agent Guard Console","aria-label":"Open Agent Guard Console",children:jsx3(Terminal,{size:12,"aria-hidden":"true"})})]})}function GuardStatusBarSlot(_props){let snap=useGuardState(),meta=MODE_META[snap.mode]??MODE_META.standard,blocked=snap.stats?.blockedCount||0;return jsx3("div",{"data-plugin-id":PLUGIN_ID,className:"ag-slot-row",children:jsx3(HostTooltip,{content:`Agent Guard (${meta.label}) \xB7 ${blocked} blocked tool call(s). Click to open Audit Console.`,children:jsxs2("button",{type:"button",className:"ag-status-btn",onClick:openAuditConsole,children:[blocked>0?jsx3(ShieldExclamationPoint,{size:12,className:"ag-tone-strict","aria-hidden":"true"}):jsx3(ModeIcon,{mode:snap.mode,size:12,className:`ag-tone-${snap.mode}`}),jsx3("span",{className:"ag-status-label",children:`Shield \xB7 ${meta.shortLabel}`}),jsx3("span",{className:"ag-status-sep",children:"\xB7"}),jsx3("span",{className:"ag-status-count","data-alert":blocked>0,children:`${blocked} blocked`})]})})})}function AuditConsoleSurfaceWrapper(props){let snap=useGuardState();return jsx3(AuditConsoleSurface,{...props,sdk,snap,actions})}cleanupDisposables.push(sdk.ui.registerSlot({id:"guard-mode-toggle",slot:"composer-toolbar",title:"Agent Guard Mode",order:10,render:GuardModeToggleSlot})),cleanupDisposables.push(sdk.ui.registerSlot({id:"guard-status",slot:"status-bar",title:"Agent Guard Status",order:15,render:GuardStatusBarSlot})),cleanupDisposables.push(sdk.ui.registerSurface({id:"audit-console",title:"Agent Guard Console",icon:"wrench",singleton:!0,render:AuditConsoleSurfaceWrapper})),cleanupDisposables.push(sdk.ui.registerCommand({id:"open-console",title:"Agent Guard: Open Security & Audit Console",titleZh:"\u5B89\u5168\u5B88\u536B\uFF1A\u6253\u5F00\u5B89\u5168\u4E0E\u5BA1\u8BA1\u63A7\u5236\u53F0",description:"Inspect blocked calls, guard modes, and path policies",descriptionZh:"\u67E5\u770B\u62E6\u622A\u8BB0\u5F55\u3001\u5207\u6362\u5B88\u536B\u6A21\u5F0F\u4E0E\u7BA1\u7406\u8DEF\u5F84\u89C4\u5219",run:openAuditConsole}))}function deactivate(){clearPluginHostTooltip();for(let dispose of cleanupDisposables)try{dispose?.()}catch{}cleanupDisposables=[],cleanupStyles?.(),cleanupStyles=null}export{activate,deactivate};
