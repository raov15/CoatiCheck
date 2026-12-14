(function(){
  const eye='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  window.nexoraAddPasswordEye=function(input){
    if(!input||input.dataset.nexoraEye)return;
    input.dataset.nexoraEye='1';const wrap=document.createElement('div');wrap.style.cssText='display:flex;align-items:center;gap:8px;margin-top:4px';
    input.replaceWith(wrap);wrap.append(input);input.style.cssText+=';flex:1;min-width:0;margin:0';
    const toggle=document.createElement('button');toggle.type='button';toggle.innerHTML=eye;toggle.className='btn btn-soft';toggle.style.cssText='display:flex;align-items:center;justify-content:center;width:48px;min-width:48px;height:48px;padding:10px';
    toggle.setAttribute('aria-label','Mostrar contraseña');toggle.setAttribute('aria-pressed','false');
    toggle.onclick=()=>{const visible=input.type==='password';input.type=visible?'text':'password';toggle.setAttribute('aria-label',visible?'Ocultar contraseña':'Mostrar contraseña');toggle.setAttribute('aria-pressed',String(visible));};wrap.append(toggle);
  };
  async function jsonRequest(url,options){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);try{const response=await fetch(url,{...options,signal:controller.signal});const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||'No se pudo completar la solicitud');return data;}catch(e){if(e.name==='AbortError')throw Error('El servidor está tardando en responder. Intenta nuevamente.');throw e;}finally{clearTimeout(timer);}}
  function changeRequiredPassword(token,currentPassword){return new Promise(resolve=>{
    const overlay=document.createElement('div');overlay.className='modal-backdrop';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Cambia tu contraseña de acceso');
    overlay.innerHTML='<form class="modal-card" style="max-width:560px"><h3>Cambia tu contraseña de acceso</h3><label>Nueva contraseña<input type="password" name="password" minlength="8" maxlength="128" autocomplete="new-password" required></label><label>Confirma tu nueva contraseña<input type="password" name="confirmation" minlength="8" maxlength="128" autocomplete="new-password" required></label><p role="status"></p><div class="modal-actions"><button type="button" class="btn btn-soft" data-cancel>Cancelar</button><button type="submit" class="btn btn-primary">Guardar contraseña</button></div></form>';
    document.body.append(overlay);const form=overlay.querySelector('form'),feedback=form.querySelector('[role=status]'),save=form.querySelector('[type=submit]'),cancel=form.querySelector('[data-cancel]');let busy=false;
    form.querySelectorAll('input').forEach(nexoraAddPasswordEye);
    const finish=result=>{form.reset();overlay.remove();resolve(result);};cancel.onclick=()=>{if(!busy)finish(false);};
    form.onsubmit=async e=>{e.preventDefault();if(busy)return;feedback.textContent='';if(form.elements.password.value!==form.elements.confirmation.value){feedback.textContent='Las contraseñas no coinciden.';return;}busy=true;save.disabled=cancel.disabled=true;save.textContent='Guardando…';
      try{await jsonRequest('/api/admin/change-password',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({current_password:currentPassword,password:form.elements.password.value})});finish(true);}catch(error){feedback.textContent=error.message;}finally{busy=false;save.disabled=cancel.disabled=false;save.textContent='Guardar contraseña';}
    };form.elements.password.focus();
  });}
  const feedbackStyle=document.createElement('style');
  feedbackStyle.textContent='.nexora-login-pending{background:#b45309!important;background-image:none!important;color:#fff!important;opacity:1!important;cursor:wait!important;transform:none!important;box-shadow:0 0 0 4px #fef3c7!important}.nexora-login-pending::before{content:"";display:inline-block;width:16px;height:16px;margin-right:10px;vertical-align:middle;border:2px solid #ffffff66;border-top-color:#fff;border-radius:50%;animation:nexora-login-spin .8s linear infinite;pointer-events:none}.nexora-login-error{background:#b91c1c!important;background-image:none!important;color:#fff!important;opacity:1!important}@keyframes nexora-login-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.nexora-login-pending::before{animation:none}}';
  document.head?.append(feedbackStyle);
  function loginFeedback(button,waiting,error){
    button.classList.remove('nexora-login-pending','nexora-login-error');
    if(waiting)button.classList.add('nexora-login-pending');
    else if(error)button.classList.add('nexora-login-error');
    button.disabled=waiting;
    if(waiting)button.setAttribute('aria-busy','true');else button.removeAttribute('aria-busy');
  }
  function afterLoginPaint(task){
    if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>setTimeout(task,0));
    else setTimeout(task,0);
  }
  let loginBusy=false;
  window.nexoraStartLogin=async function(event){
    event.preventDefault();if(loginBusy)return;
    const form=document.querySelector('#login'),button=form?.querySelector('[type=submit]'),message=document.querySelector('#message');
    if(!form||!button||!message)return;
    loginBusy=true;const previous=button.textContent;let failed=false;
    loginFeedback(button,true,false);button.textContent='Entrando…';form.setAttribute('aria-busy','true');
    message.setAttribute('role','status');message.setAttribute('aria-live','polite');message.style.color='#92400e';message.textContent='Recibimos tu clic. Verificando tus datos…';
    const slow=setTimeout(()=>{if(loginBusy)message.textContent='El servidor está tardando. Tu acceso sigue en proceso; espera un momento…';},5000);
    try{
      const password=document.querySelector('#password').value;
      const data=await jsonRequest('/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:document.querySelector('#username').value.trim(),password})});
      if(typeof data.token!=='string'||!data.token.trim())throw Error('El servidor no confirmó el acceso. Intenta nuevamente.');
      clearTimeout(slow);
      sessionStorage.setItem(tokenKey,data.token);nexoraSessionExpired=false;
      if(data.must_change_password&&!await changeRequiredPassword(data.token,password)){sessionStorage.removeItem(tokenKey);message.textContent='Debes cambiar tu contraseña para continuar.';return;}
      document.querySelector('#password').value='';message.textContent='';loginView.classList.add('hidden');appView.classList.remove('hidden');setStatus('Sesión administrativa activa.');
      const acceptedToken=data.token;
      afterLoginPaint(()=>{
        if(sessionStorage.getItem(tokenKey)!==acceptedToken||nexoraSessionExpired)return;
        Promise.resolve().then(()=>refreshAll()).catch(error=>{console.error(error);if(!nexoraSessionExpired)setStatus('Entraste al portal, pero no se pudieron actualizar todos los datos. Usa Actualizar.','error');});
        startAutomaticRefresh();
      });
    }catch(error){failed=true;message.style.color='#b91c1c';message.textContent=error.message||'No fue posible conectar con el servidor.';}
    finally{clearTimeout(slow);loginBusy=false;loginFeedback(button,false,failed);button.textContent=previous;form.removeAttribute('aria-busy');}
  };
})();
