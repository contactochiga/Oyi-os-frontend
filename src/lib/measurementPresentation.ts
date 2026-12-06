export type MeasurementUnit = "metric" | "imperial";
export function formatDistanceMeters(value: unknown, unit: MeasurementUnit): string {
  if(value==null || (typeof value!=="number"&&typeof value!=="string") || String(value).trim()==="")return "—";
  const meters=Number(value);
  if(!Number.isFinite(meters)||meters<0)return "—";
  if(unit==="imperial"){
    const feet=meters/0.3048;
    return feet>=5280 ? (Math.round(feet/5280*100)/100)+" mi" : Math.round(feet)+" ft";
  }
  return meters>=1000 ? (Math.round(meters/1000*100)/100)+" km" : (Math.round(meters*100)/100)+" m";
}
