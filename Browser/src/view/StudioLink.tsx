import { usesCloudAccount } from "../network/accountStorage";
import { isPackagedHome, PUBLIC_STUDIO_URL } from "../platform";

export default function StudioLink({ className }: { className?: string }) {
  if (isPackagedHome()) return null;
  return <a className={className} href={usesCloudAccount() ? PUBLIC_STUDIO_URL : "./"}><span aria-hidden="true">← </span>All games</a>;
}
