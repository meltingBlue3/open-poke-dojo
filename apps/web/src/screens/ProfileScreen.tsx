import { useProfileState } from "../components/profile/useProfileState";
import { ProfileHeader } from "../components/profile/ProfileHeader";
import { MatchReplayModal } from "../components/profile/MatchReplayModal";
import { ProfileHistorySection } from "../components/profile/ProfileHistorySection";
import { ProfileIdentityCard } from "../components/profile/ProfileIdentityCard";
import { ProfileCosmeticsSection } from "../components/profile/ProfileCosmeticsSection";
import { ProfileSettingsSection } from "../components/profile/ProfileSettingsSection";
import "../components/profile/profileWorkbench.css";

export function ProfileScreen() {
  const model = useProfileState();
  const { subTab, timelineRecord } = model;
  return (
    <div className="profile-page">
      <ProfileHeader model={model} />

      {subTab === "card" && <ProfileIdentityCard model={model} />}
      {subTab === "history" && <ProfileHistorySection model={model} />}
      {subTab === "cosmetics" && <ProfileCosmeticsSection model={model} />}
      {subTab === "settings" && <ProfileSettingsSection model={model} />}

      {timelineRecord && <MatchReplayModal model={{ ...model, timelineRecord }} />}
    </div>
  );
}
