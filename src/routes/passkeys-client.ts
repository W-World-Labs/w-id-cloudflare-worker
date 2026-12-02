/**
 * Passkeys Client-Side JavaScript
 * Served as /passkeys/client.js to avoid template literal escaping issues
 */

export const passkeysClientJs = `
(function(){
  var _hasPassword=true;
  var _ki='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M2 18v3c0 .6.4 1 1 1h4v-3h3v-3h2l1.4-1.4a6.5 6.5 0 1 0-4-4Z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>';

  function loadPasskeys(){
    fetch('/passkeys/list',{credentials:'include'}).then(function(r){
      if(!r.ok) throw new Error('HTTP '+r.status);
      return r.json();
    }).then(function(d){
      _hasPassword=d.hasPassword;
      var el=document.getElementById('passkey-list');
      var btn=document.getElementById('add-passkey-btn');
      var countEl=document.getElementById('passkey-count');
      if(d.count>0){countEl.textContent=d.count+' / '+d.max;countEl.style.display='inline-flex';}
      else{countEl.style.display='none';}
      if(d.count>=d.max){btn.disabled=true;btn.title='Maximum '+d.max+' passkeys reached';}
      else{btn.disabled=false;btn.title='';}
      if(!d.passkeys||!d.passkeys.length){
        el.innerHTML='<div class="row"><div class="row-left"><div class="row-icon" style="color:var(--text-faint)">'+_ki+'</div><div class="row-text"><div class="label" style="color:var(--text-dim)">No Passkeys</div><div class="sub">Add a passkey for passwordless sign-in</div></div></div></div>';
        return;
      }
      el.innerHTML=d.passkeys.map(function(pk){
        var dt=pk.deviceType==='multiDevice'?'Synced':'Device-bound';
        var used=pk.lastUsedAt?new Date(pk.lastUsedAt*1000).toLocaleDateString():'Never';
        return '<div class="row"><div class="row-left"><div class="row-icon">'+_ki+'</div><div class="row-text"><div class="label">'+(pk.name||'Passkey')+'</div><div class="sub">'+dt+' \\u00b7 Last used: '+used+'</div></div></div><button class="btn btn-danger" style="font-size:0.75rem;padding:0.3rem 0.7rem;" onclick="deletePasskey(\\x27'+pk.id+'\\x27)">Remove</button></div>';
      }).join('');
    }).catch(function(e){
      document.getElementById('passkey-list').innerHTML='<div class="row"><div class="row-left"><div class="row-icon" style="color:var(--amber)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg></div><div class="row-text"><div class="label" style="color:var(--text-dim)">Unable to load</div><div class="sub">'+e.message+'</div></div></div></div>';
    });
  }

  window.deletePasskey=function(id){
    var pw=_hasPassword?prompt('Enter your password to confirm removal:'):null;
    if(_hasPassword&&!pw)return;
    fetch('/passkeys/'+id+'/delete',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',
      body:JSON.stringify({password:pw||''})
    }).then(function(r){return r.json()}).then(function(d){
      if(d.error){alert(d.message||d.error);return;}
      loadPasskeys();
    });
  };

  window.addPasskey=function(){
    var btn=document.getElementById('add-passkey-btn');
    var st=document.getElementById('passkey-status');
    if(!_hasPassword){alert('Please set a password on your account before adding a passkey.');return;}
    var pw=prompt('Enter your password to add a passkey:');
    if(!pw)return;
    btn.disabled=true; st.textContent='Verifying...';
    fetch('/passkeys/verify-auth',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',
      body:JSON.stringify({password:pw})
    }).then(function(r){return r.json()}).then(function(d){
      if(d.error){st.textContent=d.message||d.error;btn.disabled=false;return Promise.reject({handled:true});}
      st.textContent='Waiting for authenticator...';
      return fetch('/passkeys/register-options',{credentials:'include'}).then(function(r){return r.json()});
    }).then(function(opts){
      if(opts.error){st.textContent=opts.message||opts.error;btn.disabled=false;return Promise.reject({handled:true});}
      opts.challenge=_b2b(opts.challenge);
      opts.user.id=_b2b(opts.user.id);
      if(opts.excludeCredentials)opts.excludeCredentials=opts.excludeCredentials.map(function(c){return{id:_b2b(c.id),type:c.type,transports:c.transports}});
      return navigator.credentials.create({publicKey:opts});
    }).then(function(cred){
      var name=prompt('Give this passkey a name:','My Passkey')||'Passkey';
      var resp={id:_b2s(cred.rawId),rawId:_b2s(cred.rawId),type:cred.type,
        response:{attestationObject:_b2s(cred.response.attestationObject),clientDataJSON:_b2s(cred.response.clientDataJSON)},
        clientExtensionResults:cred.getClientExtensionResults(),authenticatorAttachment:cred.authenticatorAttachment};
      return fetch('/passkeys/register',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify({response:resp,name:name})}).then(function(r){return r.json()});
    }).then(function(r){
      if(r.verified){st.textContent='';loadPasskeys();}
      else{st.textContent='Failed: '+(r.error||'unknown');}
      btn.disabled=false;
    }).catch(function(e){
      if(e&&e.handled)return;
      st.textContent=e.name==='NotAllowedError'?'':'Error: '+e.message;
      btn.disabled=false;
    });
  };

  function _b2b(s){s=s.replace(/-/g,'+').replace(/_/g,'/');s+='='.repeat((4-s.length%4)%4);var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a.buffer}
  function _b2s(b){var a=new Uint8Array(b),s='';for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/[+]/g,'-').replace(/[/]/g,'_').replace(/=+$/g,'')}

  loadPasskeys();
})();
`;
