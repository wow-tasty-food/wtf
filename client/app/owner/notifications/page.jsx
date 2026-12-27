import NotificationsPage from "./NotificationsPage";

// Owner-gated (OwnerShell renders a spinner until the session resolves),
// so this segment can't produce an instant shell — opt out of validation.
export const instant = false;

export default function Page() {
  return <NotificationsPage />;
}
