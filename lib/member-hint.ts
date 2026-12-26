/** Cached public pages are rendered for a visitor. For a signed-in member (readable pr_in hint, set by the middleware)
 *  after hydration this swaps "Sign in" for "Open dashboard" and drops the register links. */
export const MEMBER_HINT = `addEventListener("load",function(){setTimeout(function(){try{if(!/(?:^|; )pr_in=1/.test(document.cookie))return;
document.body.setAttribute("data-user","member");
document.querySelectorAll('a[href="/login"]').forEach(function(a){a.href="/home";a.textContent="Open dashboard";});
document.querySelectorAll('a[href="/register"]').forEach(function(a){a.remove();});
document.querySelectorAll('a.logo[href="/"]').forEach(function(a){a.href="/home";});}catch(e){}},800)});`;
