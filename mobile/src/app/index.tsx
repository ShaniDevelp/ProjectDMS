import { Redirect } from "expo-router";
import { useSession } from "@/lib/session";

/** Start screen: the right home for whoever is signed in. */
export default function Index() {
  const { me } = useSession();
  if (!me) return <Redirect href="/sign-in" />;
  return <Redirect href={me.role === "delivery" ? "/driver" : "/rep"} />;
}
