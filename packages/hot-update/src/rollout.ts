/**
 * The device's place in a staged rollout of one release: a number from 0 (included) to 100
 * (excluded), with two decimals, from a hash (32-bit FNV-1a) of the device id, the mini app and the
 * version. The same device always gets the same bucket for the same release, so raising the
 * percent only adds devices; another version mixes the devices again.
 */
export function rolloutBucket(deviceId: string, app: string, version: string): number {
  const text = deviceId + "\n" + app + "\n" + version;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 10000) / 100;
}

/** Whether the device takes a release rolled out to `percent` (0 to 100) of devices. */
export function inRollout(deviceId: string, app: string, version: string, percent: number): boolean {
  if (percent >= 100) return true;
  if (percent <= 0) return false;
  return rolloutBucket(deviceId, app, version) < percent;
}
