import "./home.css";
import { MEMBER_HINT } from "@/lib/member-hint";

// The home page works like an app and brings its own bars, so it sits outside app/(site) and its header and footer.
// It is rendered for a visitor and cached the same way: signed-in people are sent to /home by the middleware.
export const revalidate = 600;

export default function HomeLayout({ children }: { children: React.ReactNode }) {
  return <>{children}<script dangerouslySetInnerHTML={{ __html: MEMBER_HINT }} /></>;
}
