/* Shared, keyboard-accessible dialogs and a single responsive resolver dock. */
function Dialog({children,onClose}) {
  // Capture before React's autoFocus runs during commit, not afterwards.
  const ref=React.useRef(null),previousRef=React.useRef(document.activeElement),id=React.useId();
  React.useLayoutEffect(()=>{
    const root=ref.current,previous=previousRef.current;
    const label=root.querySelector('h3,h2');if(label){label.id=id+'-title';root.setAttribute('aria-labelledby',label.id);}
    root.querySelectorAll('.field,.rule-code,.rule-days,.seg-row').forEach((field,i)=>{
      const label=field.querySelector('label'),input=field.querySelector('input,textarea,select');
      if(label&&input){input.id ||= id+'-field-'+i;label.htmlFor=input.id;}
    });
    root.querySelectorAll('button').forEach(b=>{if(b.textContent.trim()==='✕'&&!b.getAttribute('aria-label'))b.setAttribute('aria-label',b.title||'Close');});
    if(!root.contains(document.activeElement)){
      const target=root.querySelector('[autofocus],input,textarea,select,button');(target||root).focus();
    }
    return()=>{requestAnimationFrame(()=>{if(previous?.isConnected&&(!document.activeElement||document.activeElement===document.body))previous.focus({preventScroll:true});});};
  },[]);
  return <div className="cal-overlay" role="dialog" aria-modal="true" tabIndex={-1} ref={ref}
    onClick={e=>{if(e.target===e.currentTarget)onClose();}}
    onKeyDown={e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}
      if(e.key==='Tab'){
        const items=[...ref.current.querySelectorAll('button,input,select,textarea,[tabindex="0"]')].filter(x=>!x.disabled&&x.getClientRects().length);
        const first=items[0],last=items[items.length-1];
        if(!first){e.preventDefault();return;}
        if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
      }
    }}>{children}</div>;
}

function ResolverDock({session:c,onClose,onChoose,onPreview,onPreviewEnd,onActivate,onStep,onStepPreview,onRefine,evaluate}) {
  const C=window.CHRONO,ref=React.useRef(null),closeRef=React.useRef(onClose);
  closeRef.current=onClose;
  const [pos,setPos]=React.useState({left:10,top:80});
  const [armed,setArmed]=React.useState(null),touchRef=React.useRef(false);
  const plan=c.forecast||c.plan,steps=plan?.steps||[],active=c.active||0;
  React.useLayoutEffect(()=>{
    const previous=document.activeElement,el=ref.current;
    const focus=()=>[...el.querySelectorAll('button:not([disabled])')].find(b=>b.getClientRects().length)?.focus({preventScroll:true});
    focus();const frame=requestAnimationFrame(()=>{if(document.activeElement===document.body)focus();});
    return()=>{cancelAnimationFrame(frame);requestAnimationFrame(()=>{
      if(document.activeElement&&document.activeElement!==document.body)return;
      const source=c._d.trayItem
        ? [...document.querySelectorAll('[data-trayid]')].find(e=>e.dataset.trayid===c._d.trayItem?.id)
        : [...document.querySelectorAll('[data-evid]')].find(e=>e.dataset.evid===(c._d.id||c._d.ids?.[0]));
      const target=previous?.isConnected&&previous!==document.body?previous:source||document.querySelector('.cal-today-btn');
      if(target?.getClientRects().length)target.focus({preventScroll:true});
    });};
  },[]);
  React.useEffect(()=>setArmed(null),[active,c.config,c._d]);
  React.useLayoutEffect(()=>{
    const el=ref.current;let anchor=null;
    const place=()=>{
      const vw=window.innerWidth,vh=window.innerHeight,at=c.at||{};
      // Forecasts grow/shrink the dock. Measuring the entire forecast to place
      // it moves the hovered option, causing leave/enter/reposition loops.
      // Keep the first tier anchored; use bounded overflow for later tiers.
      if(!anchor||anchor.vw!==vw||anchor.vh!==vh){
        const first=el.querySelector('.cal-resolve').getBoundingClientRect(),nav=el.querySelector('.rz-stage-nav').getBoundingClientRect();
        const pair=vw>600&&c.res.options.some(o=>o.plan?.steps.length);
        anchor={vw,vh,width:Math.min(vw-20,first.width*(pair?2:1)+(pair?16:6)),height:Math.min(vh-20,first.height+nav.height+6+(nav.height?10:0))};
      }
      let left=Math.max(10,Math.min(at.col?.right+14||at.x||10,vw-anchor.width-10)),room=vw-left-10;
      // Reserve the day plus its full-size lift area before any hover starts,
      // so neither the lifted tile nor the hovered option gets covered/moved.
      const source=[...document.querySelectorAll('.cal-col')].find(col=>col.dataset.date===c.iso);
      if(source&&vw>600){
        const r=source.getBoundingClientRect(),hasSteps=c.res.options.some(o=>o.plan?.steps.length);
        const l=r.left-(hasSteps&&source.classList.contains('lift-left')?r.width+20:0);
        const right=r.right+(hasSteps&&!source.classList.contains('lift-left')?r.width+20:0);
        if(vw-right-24>=258){left=right+14;room=vw-left-10;}
        else if(l-24>=258){room=l-24;left=Math.max(10,l-14-Math.min(anchor.width,room));room=l-14-left;}
      }
      const top=Math.max(10,Math.min((at.y||120)-35,vh-anchor.height-10));
      setPos({left,top,maxWidth:room,'--resolver-room':(vh-top-10)+'px'});
    };
    place();const ro=new ResizeObserver(place);ro.observe(el);window.addEventListener('resize',place);
    return()=>{ro.disconnect();window.removeEventListener('resize',place);};
  },[c.at]);
  React.useEffect(()=>{
    const outside=e=>{if(e.target.closest?.('.cal-overlay,.cal-bar,.queue-bar,.mobile-tools'))return;if(ref.current&&!ref.current.contains(e.target))closeRef.current();};
    document.addEventListener('pointerdown',outside);
    return()=>document.removeEventListener('pointerdown',outside);
  },[]);
  const action=(opt,chosen,handler,preview,disabled=false)=><button key={opt.key} className={'rz-opt '+opt.kind+(chosen?' chosen':'')} disabled={disabled}
    title={opt.desc||opt.label} aria-label={opt.desc||opt.label} aria-pressed={!!chosen}
    onPointerDown={e=>{touchRef.current=e.pointerType==='touch'||e.pointerType==='pen';}}
    onClick={()=>{if(touchRef.current||window.matchMedia?.('(pointer: coarse)').matches){preview();setArmed({handler,label:opt.label||optLabel(opt),tier:active});}else handler();}}
    onMouseEnter={()=>{if(!touchRef.current)preview();}} onMouseLeave={()=>{if(!touchRef.current)onPreviewEnd();}} onFocus={preview} onBlur={()=>{if(!touchRef.current)onPreviewEnd();}}>
    <span className="rz-ic" aria-hidden="true">{optIcon(opt)}</span><span className="rz-cap">{opt.label||optLabel(opt)}</span>
  </button>;
  const prefixChoices=index=>{const out={};c.plan.steps.slice(0,index).forEach(s=>{if(c.choices[s.key])out[s.key]=c.choices[s.key];});return out;};
  const toggle=(field,id)=>{
    const next={...c.config},ids=new Set(next[field]||[]);ids.has(id)?ids.delete(id):ids.add(id);next[field]=[...ids];
    const other=field==='stashIds'?'protectedIds':'stashIds';next[other]=(next[other]||[]).filter(x=>x!==id);onRefine(next);
  };
  const activate=t=>{setArmed(null);onActivate(t);requestAnimationFrame(()=>{const el=ref.current?.querySelectorAll('.cal-resolve')[t];if(el)ref.current.scrollTop=Math.max(0,el.offsetTop-44);});};
  const confirm=t=>armed?.tier===t&&<div className="rz-confirm"><small>Previewing {armed.label}</small><button className="btn primary" onClick={()=>{const run=armed.handler;setArmed(null);run();}}>Apply {armed.label}</button></div>;
  return <section ref={ref} className="resolver-dock" style={pos} aria-label="Resolve placement" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}>
    <nav className="rz-stage-nav" aria-label="Resolver steps">{[0,...steps.map((s,i)=>i+1)].map(t=><button key={t} disabled={t>0&&(!c.selected||!!c.forecast)} aria-current={active===t?'step':undefined} onClick={()=>activate(t)}>Tier {t+1}</button>)}</nav>
    <article className={'cal-resolve'+(active!==0?' tier-dim':'')}>
      <div className="rz-head"><button className="rz-tier-title" aria-current={active===0?'step':undefined} onClick={()=>activate(0)}>1 · Place {c._d.mode==='group'?'group':c._d.title||c._d.trayItem?.title||'block'}</button><button className="rz-x" aria-label="Cancel placement" onClick={onClose}>✕</button></div>
      <div className="rz-opts">
        {!c.res.options.length&&<p className="rz-empty">No safe placement with these constraints. Unpin a blocker, adjust Precision, or choose another time.</p>}
        {c.res.options.map(opt=>action(opt,c.selected?.key===opt.key,()=>onChoose(opt),()=>onPreview(opt),active!==0))}
      </div>
      {c._d.mode!=='group'&&<details className="rz-precision"><summary>Precision · {c.res.blockers?.length||0} neighbors</summary>
        {(c.res.blockers?.length||0)>1&&<label>Split direction <input aria-label="Number of neighbors to move up" type="range" min="0" max={c.res.blockers.length} value={c.config.cut??Math.floor(c.res.blockers.length/2)} disabled={active!==0} onChange={e=>onRefine({...c.config,cut:+e.target.value})}/><small>{c.config.cut??Math.floor(c.res.blockers.length/2)} up · remaining down</small></label>}
        {(c.res.blockers||[]).map(b=><div key={b.id} className="rz-constraint"><span>{b.title}<small>{C.fmtTime(b.start)}–{C.fmtTime(b.end)}{!C.canMove(b)?' · fixed':''}</small></span>
          {C.canMove(b)&&<label><input type="checkbox" aria-label={'Keep '+b.title+' at its time'} disabled={active!==0} checked={(c.config.protectedIds||[]).includes(b.id)} onChange={()=>toggle('protectedIds',b.id)}/>Keep</label>}
          {C.canStash(b)&&<label><input type="checkbox" aria-label={'Send '+b.title+' to tray'} disabled={active!==0} checked={(c.config.stashIds||[]).includes(b.id)} onChange={()=>toggle('stashIds',b.id)}/>Tray</label>}
        </div>)}
      </details>}
      {confirm(0)}
    </article>
    {steps.map((step,index)=>{
      const tier=index+1,enabled=!!c.selected&&active===tier&&!c.forecast;
      return <article key={step.key} className={'cal-resolve tier-step'+(!enabled?' tier-dim':'')}>
        <div className="rz-head"><button className="rz-tier-title" disabled={!c.selected||!!c.forecast} aria-current={enabled?'step':undefined} onClick={()=>activate(tier)}>{tier+1} · {step.title}</button></div>
        <p className="rz-step-detail">{step.blockers.length?'Bumps '+step.blockers.map(b=>b.title).join(', '):'Reaches the edge of the day'}</p>
        <div className="rz-opts">{['push','shrink'].map(choice=>{
          let valid=false;if(c.selected&&!c.forecast){const choices=prefixChoices(index);choices[step.key]=choice;valid=evaluate(choices).valid;}
          const opt={key:choice==='push'?step.dir:'shrink',kind:choice==='shrink'?'squeeze':'scootch',label:choice==='push'?'Push':'Shorten',desc:choice==='push'?'Continue moving neighbors '+step.dir:'Shorten '+step.title+' to fit'};
          return action(opt,c.choices?.[step.key]===choice,()=>onStep(index,choice),()=>onStepPreview(index,choice),!enabled||!valid);
        })}</div>
        <small className="rz-step-status">{c.choices?.[step.key]?'Selected · click the title to revisit':c.forecast?(step.choice==='shrink'?'Preview: shorten this block':'Preview: continue pushing'):enabled?'Choose to continue':'Upcoming step'}</small>
        {confirm(tier)}
      </article>;
    })}
  </section>;
}
Object.assign(window,{Dialog,ResolverDock});
