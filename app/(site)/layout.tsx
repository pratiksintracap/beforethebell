import { Header, Footer, AppBar, APPBAR_CURRENT } from "@/components/Chrome";

// The public pages that need no one's identity: marketing, private credit, raise guides, articles, legal,
// partners, IPO calendar. They are rendered for a visitor and cached: rebuilt at most every 10 minutes, and at
// once when the desk changes a deal (revalidatePath("/", "layout")). A signed-in member who opens one sees the
// visitor header with "Sign in" swapped for "Open dashboard", from the readable pr_in hint the middleware sets.
export const revalidate = 600;

const MEMBER_HINT = `(function(){try{if(!/(?:^|; )pr_in=1/.test(document.cookie))return;
document.body.setAttribute("data-user","member");
document.querySelectorAll('a[href="/login"]').forEach(function(a){a.href="/home";a.textContent="Open dashboard";});
document.querySelectorAll('a[href="/register"]').forEach(function(a){a.remove();});
document.querySelectorAll('a.logo[href="/"]').forEach(function(a){a.href="/home";});}catch(e){}})();`;

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header user={null} />
      {children}
      <Footer user={null} />
      <AppBar user={null} />
      <script dangerouslySetInnerHTML={{ __html: APPBAR_CURRENT }} />
      <script dangerouslySetInnerHTML={{ __html: MEMBER_HINT }} />
    </>
  );
}
