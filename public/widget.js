(() => {
  const src = document.currentScript?.src;
  if (!src || document.querySelector('[data-raptee-launcher]')) return;
  const origin = new URL(src).origin;
  const launcher = document.createElement('button');
  launcher.dataset.rapteeLauncher = '';
  launcher.textContent = 'Chat with Raptee';
  Object.assign(launcher.style, {position:'fixed',bottom:'20px',right:'20px',padding:'12px 18px',background:'#006f70',color:'white',border:0,borderRadius:'24px',zIndex:1000});
  // Top-level sign-in also works when the browser blocks third-party cookies.
  launcher.onclick = () => window.open(origin+'/widget','raptee-support','popup,width=480,height=760,noopener');
  document.body.append(launcher);
})();
