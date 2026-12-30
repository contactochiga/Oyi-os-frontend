import { notFound } from "next/navigation";
import SpatialPreviewFixture from "./SpatialPreviewFixture";
export const metadata = { robots: { index: false, follow: false } };
export default function Page() {
  if (process.env.VERCEL_ENV !== "preview" && !(process.env.NODE_ENV === "development" && process.env.OYI_SPATIAL_PREVIEW === "1")) notFound();
  return <SpatialPreviewFixture />;
}
