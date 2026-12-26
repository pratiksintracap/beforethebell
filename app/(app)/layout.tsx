import { OBJ_SCRIPT } from "@/lib/obj3d";
import { Header, Footer, AppBar, APPBAR_CURRENT } from "@/components/Chrome";
import { getUser } from "@/lib/auth";
import { unreadCount } from "@/lib/notify";
import { isDesk } from "@/lib/perm";

// The product and every page that depends on who is signed in: built on each request.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  const unread = await unreadCount(user);
  const role = user ? (isDesk(user) ? "admin" : "member") : "";
  return (
    <>
      {role && <script dangerouslySetInnerHTML={{ __html: `document.body.setAttribute("data-user",${JSON.stringify(role)})` }} />}
      <Header user={user} unread={unread} />
      {children}
      <Footer user={user} />
      <AppBar user={user} unread={unread} />
      <script dangerouslySetInnerHTML={{ __html: APPBAR_CURRENT + ";" + OBJ_SCRIPT }} />
    </>
  );
}
