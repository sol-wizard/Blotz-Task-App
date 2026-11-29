import { useEffect } from "react";
import { Redirect } from "expo-router";

import LoadingScreen from "@/shared/components/loading-screen";
import { UpdateRequiredScreen } from "@/shared/components/update-required-screen";
import { UpdateCheckStatus, useUpdateCheck } from "@/shared/hooks/useUpdateCheck";
import { analytics } from "@/shared/services/analytics";
import { SCREEN_NAMES } from "@/shared/constants/posthog-events";

export default function UpdateRequiredRoute() {
  const updateCheck = useUpdateCheck();

  const hasUpdate =
    updateCheck.status === UpdateCheckStatus.Outdated ||
    updateCheck.status === UpdateCheckStatus.ForceUpdate;

  useEffect(() => {
    if (hasUpdate) analytics.trackScreenViewed(SCREEN_NAMES.UPDATE_REQUIRED);
  }, [hasUpdate]);

  if (updateCheck.status === UpdateCheckStatus.Pending) return <LoadingScreen />;
  if (updateCheck.status === UpdateCheckStatus.UpToDate) return <Redirect href="/" />;

  return (
    <UpdateRequiredScreen
      storeUrl={updateCheck.storeUrl}
      forced={updateCheck.status === UpdateCheckStatus.ForceUpdate}
    />
  );
}
