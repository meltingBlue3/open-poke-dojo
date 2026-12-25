import { useProfileState } from "../components/profile/useProfileState";
import { ProfileHeader } from "../components/profile/ProfileHeader";
import { MatchReplayModal } from "../components/profile/MatchReplayModal";
import { ProfileHistorySection } from "../components/profile/ProfileHistorySection";
import { ProfileIdentityCard } from "../components/profile/ProfileIdentityCard";
import { ProfileCosmeticsSection } from "../components/profile/ProfileCosmeticsSection";
import { ProfileSettingsSection } from "../components/profile/ProfileSettingsSection";

export function ProfileScreen() {
  const model = useProfileState();
  const { subTab, timelineRecord } = model;
  return (
    <div
      style={{
        padding: 0,
        width: "100%",
        margin: "0 auto",
      }}
    >
      <ProfileHeader model={model} />

      {subTab === "card" && <ProfileIdentityCard model={model} />}
      {/* 2. Match History & T1-Tn Timeline */}
      {subTab === "history" && <ProfileHistorySection model={model} />}

      {/* 3. Free Cosmetics Live Workshop */}
      {subTab === "cosmetics" && <ProfileCosmeticsSection model={model} />}

      {/* 4. System Settings */}
      {subTab === "settings" && <ProfileSettingsSection model={model} />}

      {/* T1-Tn Turn Timeline Replay Modal */}
      {timelineRecord && <MatchReplayModal model={{ ...model, timelineRecord }} />}
    </div>
  );
}
