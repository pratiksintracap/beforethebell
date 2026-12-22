import { Header, Footer, AppBar, APPBAR_CURRENT } from "@/components/Chrome";

// The public marketing pages. A signed-in person is sent to /home by the middleware before reaching them
// (the desk's ?site=1 peek is meant to show the visitor's view), so they are rendered for a visitor and cached:
// rebuilt at most every 10 minutes, and at once when the desk changes a deal (revalidatePath("/", "layout")).
export const revalidate = 600;

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header user={null} />
      {children}
      <Footer user={null} />
      <AppBar user={null} />
      <script dangerouslySetInnerHTML={{ __html: APPBAR_CURRENT }} />
    </>
  );
}
