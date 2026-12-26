import { OBJ_SCRIPT } from "@/lib/obj3d";
import { Header, Footer, AppBar, APPBAR_CURRENT } from "@/components/Chrome";
import { MEMBER_HINT } from "@/lib/member-hint";

// The public pages that need no one's identity: marketing, private credit, raise guides, articles, legal,
// partners, IPO calendar. They are rendered for a visitor and cached: rebuilt at most every 10 minutes, and at
// once when the desk changes a deal (revalidatePath("/", "layout")). A signed-in member who opens one sees the
// visitor header with "Sign in" swapped for "Open dashboard", from the readable pr_in hint the middleware sets.
export const revalidate = 600;

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header user={null} />
      {children}
      <Footer user={null} />
      <AppBar user={null} />
      <script dangerouslySetInnerHTML={{ __html: APPBAR_CURRENT + ";" + OBJ_SCRIPT }} />
      <script dangerouslySetInnerHTML={{ __html: MEMBER_HINT }} />
    </>
  );
}
