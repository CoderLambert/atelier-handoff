/**
 * @file 为外部插件沙箱入口 HTML 注入零侵入的通用 Plugin Shell Runtime 脚本。
 * @implementation 仅在 /plugin-assets 返回插件 manifest.uiEntry 对应的 HTML 时于 </body> 前注入自包含 IIFE：通过独立 MessageChannel 透传 Space/g/i/斜杠/Alt+Shift+G 给宿主，并在 Shadow DOM 内提供与宿主同源算法一致的 f / Space f 实时 Hint 模式。
 * @updated 2026-12-29T09:40:00-08:00
 */
import { ATELIER_SHELL_RUNTIME_INIT_TYPE } from '#shared/plugins/shell-runtime-protocol.js';

export const SHELL_RUNTIME_MARKER = 'data-atelier-shell-runtime="1"';

const SHELL_RUNTIME_SCRIPT = `(function(){
if(window.__ATELIER_SHELL_RUNTIME__)return;
window.__ATELIER_SHELL_RUNTIME__=true;
var INIT_TYPE=${JSON.stringify(ATELIER_SHELL_RUNTIME_INIT_TYPE)};
var port=null;
var prefs={enabled:true,singleKeyLeaderEnabled:true};
var themeVars={},appliedThemeKeys=[];
var labels={hudTitle:'Hint',hudPlaceholder:'Type key…',hudNoMatch:'No match'};
var hintActive=false,hintTargets=[],hintPrefix='',hintNoMatch=false,dismissTimer=0;
var shadowHost=null,shadowRoot=null,styleEl=null,layerEl=null,hudEl=null;
var flashTimers=typeof WeakMap!=='undefined'?new WeakMap():null;
var SINGLE_KEYS=['a','s','d','j','k','l','e','w','r','u','i','o','c','v','n','m','q','g','h','p'];
var TREE_PREFIX=['t','z','x','b','y'];
var TWO_POOL=[];
for(var pi=0;pi<TREE_PREFIX.length;pi++){for(var si=0;si<SINGLE_KEYS.length;si++){TWO_POOL.push(TREE_PREFIX[pi]+SINGLE_KEYS[si]);}}
var SELECTOR='button,a[href],input,textarea,[role="button"],[role="tab"],[role="switch"],[role="menuitem"],[role="treeitem"],[role="combobox"],[tabindex]:not([tabindex="-1"]),[data-hint-target]';

function post(msg){if(port){try{port.postMessage(msg);}catch(_){}}}
function isEditable(el){
  if(!el||!(el instanceof Element))return false;
  var tag=el.tagName;
  if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT')return true;
  if(el.isContentEditable)return true;
  var role=el.getAttribute('role');
  if(role==='textbox'||role==='searchbox'||role==='combobox'||role==='spinbutton')return true;
  return Boolean(el.closest('[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"],.monaco-editor,.xterm'));
}
function isNativeControl(el){
  if(!el||!(el instanceof Element))return false;
  return Boolean(el.closest('button,a[href],summary,[role="button"],[role="tab"],[role="radio"],[role="checkbox"],[role="switch"],[role="menuitem"]'));
}
function isDialogOpen(){
  return Boolean(document.querySelector('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"],[role="menu"][data-state="open"],[role="listbox"][data-state="open"],[data-shortcuts-recording="true"]'));
}
function isIme(e){return Boolean(e.isComposing||e.keyCode===229||e.key==='Process'||e.key==='Dead');}
function isContainingBlock(st){
  var c=st.contain||'',wc=st.willChange||'';
  return (st.transform&&st.transform!=='none')||(st.filter&&st.filter!=='none')||(st.backdropFilter&&st.backdropFilter!=='none')||(st.perspective&&st.perspective!=='none')||/\b(paint|layout|strict|content)\b/.test(c)||/\b(transform|filter|perspective|backdrop-filter)\b/.test(wc);
}
function isDisabledOrHidden(el){
  if(el.hidden||el.hasAttribute('disabled')||el.getAttribute('aria-disabled')==='true')return true;
  if(el.closest('[aria-hidden="true"],[inert]'))return true;
  var fs=el.closest('fieldset[disabled]');
  if(fs){var leg=fs.querySelector(':scope > legend');if(!leg||!leg.contains(el))return true;}
  var selfSt=window.getComputedStyle(el);
  if(selfSt.display==='none'||selfSt.visibility==='hidden'||selfSt.opacity==='0'||selfSt.pointerEvents==='none')return true;
  var cur=el.parentElement;
  while(cur&&cur!==document.documentElement){
    var st=window.getComputedStyle(cur);
    if(st.display==='none'||st.opacity==='0')return true;
    cur=cur.parentElement;
  }
  return false;
}
function clippedRect(el){
  var r=el.getBoundingClientRect();
  var left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(window.innerWidth,r.right),bottom=Math.min(window.innerHeight,r.bottom);
  var skipFixed=window.getComputedStyle(el).position==='fixed';
  var cur=el.parentElement;
  while(cur&&cur!==document.body&&cur!==document.documentElement){
    var st=window.getComputedStyle(cur);
    if(skipFixed){
      if(isContainingBlock(st)){skipFixed=false;}
      else{cur=cur.parentElement;continue;}
    }
    if(/auto|scroll|hidden|clip/.test((st.overflow||'')+' '+(st.overflowX||'')+' '+(st.overflowY||''))){
      var ar=cur.getBoundingClientRect();
      left=Math.max(left,ar.left);top=Math.max(top,ar.top);right=Math.min(right,ar.right);bottom=Math.min(bottom,ar.bottom);
    }
    if(st.position==='fixed'){skipFixed=true;}
    cur=cur.parentElement;
  }
  var w=right-left,h=bottom-top;
  if(w<14||h<14)return null;
  if(typeof document.elementFromPoint==='function'){
    var hit=document.elementFromPoint(left+w/2,top+h/2);
    if(hit&&hit!==el&&!el.contains(hit)&&!hit.contains(el))return null;
  }
  return {left:left,top:top,width:w,height:h};
}
function scoreEl(el){
  var wAttr=Number(el.getAttribute('data-hint-weight'));
  if(wAttr>0&&!Number.isNaN(wAttr))return wAttr;
  var role=el.getAttribute('role')||'';
  var zone=el.getAttribute('data-hint-zone')||'';
  if(zone==='tree'||role==='treeitem'||el.closest('aside,[role="tree"]'))return 15;
  var tag=el.tagName;
  if(tag==='INPUT'||tag==='TEXTAREA')return 92;
  if(role==='tab')return 86;
  if(role==='switch')return 82;
  if(el.closest('main'))return 74;
  if(el.closest('header'))return 65;
  return 55;
}
function scanTargets(){
  var nodes=document.querySelectorAll(SELECTOR);
  var cands=[],seenRects={};
  for(var i=0;i<nodes.length;i++){
    var el=nodes[i];
    if(!(el instanceof HTMLElement)||el===shadowHost)continue;
    if(isDisabledOrHidden(el))continue;
    var rect=clippedRect(el);
    if(!rect)continue;
    var rk=Math.round(rect.top/4)+':'+Math.round(rect.left/4)+':'+Math.round(rect.width/8)+':'+Math.round(rect.height/8);
    if(seenRects[rk])continue;
    seenRects[rk]=true;
    cands.push({el:el,rect:rect,weight:scoreEl(el),idx:i});
  }
  var high=[],low=[];
  for(var j=0;j<cands.length;j++){if(cands[j].weight>=40)high.push(cands[j]);else low.push(cands[j]);}
  high.sort(function(a,b){
    if(b.weight!==a.weight)return b.weight-a.weight;
    if(Math.abs(a.rect.top-b.rect.top)>6)return a.rect.top-b.rect.top;
    return a.rect.left-b.rect.left;
  });
  var out=[],sIdx=0,tIdx=0;
  for(var h=0;h<high.length;h++){
    var lbl=sIdx<SINGLE_KEYS.length?SINGLE_KEYS[sIdx++]:(tIdx<TWO_POOL.length?TWO_POOL[tIdx++]:'');
    if(!lbl)break;
    out.push({el:high[h].el,rect:high[h].rect,label:lbl,tier:lbl.length===1?'primary':'secondary'});
  }
  for(var l=0;l<low.length;l++){
    var tl=tIdx<TWO_POOL.length?TWO_POOL[tIdx++]:'';
    if(!tl)break;
    out.push({el:low[l].el,rect:low[l].rect,label:tl,tier:'tree'});
  }
  return out;
}
var STATIC_CSS='.badge{position:fixed;display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 4px;border-radius:4px;font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;text-transform:uppercase;letter-spacing:.03em;box-shadow:0 2px 6px rgba(0,0,0,.22);border:1px solid var(--ui-border,#d4dcd5);background:var(--ui-primary,#334c36);color:var(--ui-primary-foreground,#ffffff);transition:opacity 70ms ease;}'+
'.badge[data-tier="tree"]{background:var(--ui-card,#ffffff);color:var(--ui-foreground,#1c241d);}'+
'.badge[data-dim="1"]{opacity:.15;}'+
'.typed{opacity:.85;text-decoration:underline;}'+
'.hud{position:fixed;top:10px;left:50%;transform:translateX(-50%);display:inline-flex;align-items:center;gap:8px;padding:5px 12px;border-radius:999px;background:var(--ui-card,#ffffff);color:var(--ui-foreground,#1c241d);border:1px solid var(--ui-border,#d4dcd5);box-shadow:0 8px 24px rgba(0,0,0,.18);font:500 12px/1.2 -apple-system,BlinkMacSystemFont,sans-serif;}'+
'.hud[data-err="1"]{border-color:var(--ui-destructive,#c93636);color:var(--ui-destructive,#c93636);}'+
'.hud-key{padding:1px 6px;border-radius:4px;background:var(--ui-primary,#334c36);color:var(--ui-primary-foreground,#ffffff);font:700 11px/1.3 ui-monospace,monospace;text-transform:uppercase;}'+
'.hud-meta{color:var(--ui-muted-foreground,#5a665b);}.hud[data-err="1"] .hud-meta{color:var(--ui-destructive,#c93636);}';
function ensureShadow(){
  if(shadowHost&&shadowHost.isConnected)return;
  shadowHost=document.createElement('div');
  shadowHost.setAttribute('data-atelier-shell-hint-host','1');
  shadowHost.style.cssText='position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  shadowRoot=shadowHost.attachShadow({mode:'open'});
  styleEl=document.createElement('style');
  styleEl.textContent=STATIC_CSS;
  layerEl=document.createElement('div');
  hudEl=document.createElement('div');
  shadowRoot.appendChild(styleEl);
  shadowRoot.appendChild(layerEl);
  shadowRoot.appendChild(hudEl);
  (document.body||document.documentElement).appendChild(shadowHost);
  applyThemeStyle();
}
function applyThemeStyle(){
  if(!shadowHost)return;
  for(var r=0;r<appliedThemeKeys.length;r++){
    if(!(appliedThemeKeys[r] in themeVars)){shadowHost.style.removeProperty(appliedThemeKeys[r]);}
  }
  var nextKeys=[],keys=Object.keys(themeVars);
  for(var i=0;i<keys.length;i++){
    var k=keys[i];
    if(k.indexOf('--')===0&&typeof themeVars[k]==='string'){
      shadowHost.style.setProperty(k,themeVars[k]);
      nextKeys.push(k);
    }
  }
  appliedThemeKeys=nextKeys;
}
function renderHint(){
  if(!hintActive){if(shadowHost&&shadowHost.isConnected)shadowHost.remove();return;}
  ensureShadow();
  layerEl.textContent='';
  var p=hintPrefix.toLowerCase();
  for(var i=0;i<hintTargets.length;i++){
    var item=hintTargets[i];
    var sp=document.createElement('span');
    sp.className='badge';
    sp.setAttribute('data-tier',item.tier);
    sp.style.left=Math.max(2,item.rect.left)+'px';
    sp.style.top=Math.max(2,item.rect.top)+'px';
    if(p&&item.label.indexOf(p)!==0){sp.setAttribute('data-dim','1');sp.textContent=item.label;}
    else if(p){
      var tSp=document.createElement('span');tSp.className='typed';tSp.textContent=p;
      sp.appendChild(tSp);sp.appendChild(document.createTextNode(item.label.slice(p.length)));
    }else{sp.textContent=item.label;}
    layerEl.appendChild(sp);
  }
  hudEl.className='hud';
  if(hintNoMatch)hudEl.setAttribute('data-err','1');else hudEl.removeAttribute('data-err');
  hudEl.textContent='';
  var title=document.createElement('span');title.textContent=labels.hudTitle;hudEl.appendChild(title);
  if(p){var k=document.createElement('span');k.className='hud-key';k.textContent=p;hudEl.appendChild(k);}
  var meta=document.createElement('span');meta.className='hud-meta';
  meta.textContent=hintNoMatch?labels.hudNoMatch:(p?'':labels.hudPlaceholder);
  hudEl.appendChild(meta);
}
function closeHint(){
  if(dismissTimer){clearTimeout(dismissTimer);dismissTimer=0;}
  if(!hintActive)return;
  hintActive=false;hintTargets=[];hintPrefix='';hintNoMatch=false;
  renderHint();
  post({kind:'hint.state',active:false});
}
function openHint(){
  if(dismissTimer){clearTimeout(dismissTimer);dismissTimer=0;}
  var found=scanTargets();
  if(!found.length)return;
  hintTargets=found;hintPrefix='';hintNoMatch=false;hintActive=true;
  renderHint();
  post({kind:'hint.state',active:true});
}
function flashEl(el){
  var existing=flashTimers?flashTimers.get(el):null;
  var prev=existing?existing.prev:el.style.boxShadow;
  if(existing)clearTimeout(existing.tid);
  var ring=themeVars['--ui-ring']||'#334c36',bg=themeVars['--ui-background']||'#ffffff';
  el.style.boxShadow='0 0 0 2px '+bg+', 0 0 0 4px '+ring;
  var tid=setTimeout(function(){el.style.boxShadow=prev;if(flashTimers)flashTimers.delete(el);},420);
  if(flashTimers)flashTimers.set(el,{tid:tid,prev:prev});
}
function executeHint(el){
  closeHint();
  flashEl(el);
  if(el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.isContentEditable){
    el.focus();
    if(typeof el.select==='function')try{el.select();}catch(_){}
  }else{
    el.click();
  }
}

window.addEventListener('message',function(e){
  if(e.source!==window.parent||!e.data||e.data.type!==INIT_TYPE||e.data.protocolVersion!==1||!e.ports||!e.ports[0])return;
  if(port){try{port.close();}catch(_){}}
  port=e.ports[0];
  if(e.data.preferences)prefs=e.data.preferences;
  if(e.data.cssVars){themeVars=e.data.cssVars;applyThemeStyle();}
  if(e.data.labels)labels=e.data.labels;
  port.onmessage=function(ev){
    var m=ev.data;if(!m||typeof m!=='object')return;
    if(m.kind==='hint.open'){openHint();}
    else if(m.kind==='hint.close'){closeHint();}
    else if(m.kind==='preferences.sync'&&m.preferences){prefs=m.preferences;if(!prefs.enabled||prefs.singleKeyLeaderEnabled===false)closeHint();}
    else if(m.kind==='theme.sync'&&m.cssVars){themeVars=m.cssVars;applyThemeStyle();}
    else if(m.kind==='labels.sync'&&m.labels){labels=m.labels;if(hintActive)renderHint();}
  };
  port.start();
});

document.addEventListener('keydown',function(e){
  if(!hintActive)return;
  if(isIme(e))return;
  if(e.metaKey||e.ctrlKey||e.altKey){closeHint();return;}
  e.preventDefault();e.stopPropagation();
  if(e.key==='Escape'){closeHint();return;}
  if(e.key==='Backspace'){
    if(dismissTimer){clearTimeout(dismissTimer);dismissTimer=0;}
    if(!hintPrefix){closeHint();return;}
    hintNoMatch=false;hintPrefix=hintPrefix.slice(0,-1);renderHint();return;
  }
  if(/^[a-z]$/i.test(e.key)){
    var next=hintPrefix+e.key.toLowerCase();
    var matched=[];
    for(var i=0;i<hintTargets.length;i++){if(hintTargets[i].label.indexOf(next)===0)matched.push(hintTargets[i]);}
    if(matched.length===1&&matched[0].label===next){executeHint(matched[0].el);return;}
    hintPrefix=next;
    if(matched.length===0){
      hintNoMatch=true;renderHint();
      if(dismissTimer)clearTimeout(dismissTimer);
      dismissTimer=setTimeout(closeHint,450);
    }else{hintNoMatch=false;renderHint();}
  }
},true);

document.addEventListener('keydown',function(e){
  if(e.defaultPrevented||hintActive||!prefs.enabled||isIme(e)||e.repeat)return;
  var altShiftG=e.altKey&&e.shiftKey&&!e.ctrlKey&&!e.metaKey&&(e.code==='KeyG'||e.key.toLowerCase()==='g');
  var modShiftSemi=(e.metaKey||e.ctrlKey)&&e.shiftKey&&!e.altKey&&(e.code==='Semicolon'||e.key===';'||e.key===':');
  if(altShiftG||modShiftSemi){
    e.preventDefault();e.stopPropagation();
    post({kind:'shortcut.trigger',action:'quick-jump'});
    return;
  }
  if(prefs.singleKeyLeaderEnabled===false||e.metaKey||e.ctrlKey||e.altKey)return;
  if(isDialogOpen()||isEditable(e.target))return;
  var k=e.key.toLowerCase();
  if(e.key===' '&&!e.shiftKey&&!isNativeControl(e.target)){
    e.preventDefault();e.stopPropagation();
    post({kind:'shortcut.trigger',action:'leader-root'});
    return;
  }
  if(k==='g'&&!e.shiftKey){
    e.preventDefault();e.stopPropagation();
    post({kind:'shortcut.trigger',action:'leader-go'});
    return;
  }
  if(k==='i'&&!e.shiftKey){
    e.preventDefault();e.stopPropagation();
    post({kind:'shortcut.trigger',action:'focus-composer'});
    return;
  }
  if(e.key==='/'){
    e.preventDefault();e.stopPropagation();
    post({kind:'shortcut.trigger',action:'global-search'});
    return;
  }
  if(k==='f'&&!e.shiftKey){
    e.preventDefault();e.stopPropagation();
    openHint();
  }
},false);

window.addEventListener('resize',closeHint,{passive:true});
window.addEventListener('blur',closeHint);
window.addEventListener('scroll',closeHint,{capture:true,passive:true});
})();`;

export function injectPluginShellRuntimeHtml(html: string): string {
  if (html.includes(SHELL_RUNTIME_MARKER)) {
    return html;
  }
  const tag = `<script ${SHELL_RUNTIME_MARKER}>${SHELL_RUNTIME_SCRIPT}</script>`;
  const bodyCloseIdx = html.toLowerCase().lastIndexOf('</body>');
  if (bodyCloseIdx !== -1) {
    return `${html.slice(0, bodyCloseIdx)}${tag}${html.slice(bodyCloseIdx)}`;
  }
  const htmlCloseIdx = html.toLowerCase().lastIndexOf('</html>');
  if (htmlCloseIdx !== -1) {
    return `${html.slice(0, htmlCloseIdx)}${tag}${html.slice(htmlCloseIdx)}`;
  }
  return `${html}${tag}`;
}
