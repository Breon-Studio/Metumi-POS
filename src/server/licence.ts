import { licenceState } from "@/lib/licence";

/** This deployment's subscription state (PAID_UNTIL env var; unset = not checked). */
export const currentLicence = () => licenceState(process.env.PAID_UNTIL);
