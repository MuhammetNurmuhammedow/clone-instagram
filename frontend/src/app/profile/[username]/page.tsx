import ProfilePage from "@/components/profile/ProfilePage";

interface ProfileRouteProps {
  params: Promise<{ username: string }>;
}

export default async function Profile({ params }: ProfileRouteProps) {
  const { username } = await params;
  return <ProfilePage username={username} />;
}

