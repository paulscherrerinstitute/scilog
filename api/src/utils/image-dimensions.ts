import {imageSize} from 'image-size';

export interface ImageDimensions {
  width: number;
  height: number;
}

/** Return the pixel dimensions as displayed after EXIF rotation. */
export function readImageDimensions(
  header: Buffer,
): ImageDimensions | undefined {
  try {
    const {width, height, orientation} = imageSize(header);
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width <= 0 ||
      height <= 0
    )
      return;
    return orientation && orientation >= 5 && orientation <= 8
      ? {width: height, height: width}
      : {width, height};
  } catch {
    // Unsupported formats and headers longer than our prefix are still valid attachments.
    return undefined;
  }
}
