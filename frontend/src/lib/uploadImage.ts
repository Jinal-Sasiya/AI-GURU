export const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export interface UploadImageResponse {
  success: boolean;
  image_id: string;
  filename: string;
  message: string;
}

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");

function getFileExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf(".");
  if (dotIndex === -1) {
    return "";
  }
  return filename.slice(dotIndex).toLowerCase();
}

export type ImageValidationCode =
  | "uploadEmpty"
  | "uploadTooBig"
  | "uploadInvalidType";

export type UploadErrorCode =
  | ImageValidationCode
  | "uploadNetworkError"
  | "uploadFailed";

export interface ImageValidationFailure {
  code: ImageValidationCode;
  fallbackMessage: string;
}

export class UploadRequestError extends Error {
  readonly code: UploadErrorCode;
  readonly isServerDetail: boolean;

  constructor(code: UploadErrorCode, message: string, isServerDetail = false) {
    super(message);
    this.code = code;
    this.isServerDetail = isServerDetail;
  }
}

export function validateImageFileCode(
  file: File,
): ImageValidationFailure | null {
  if (file.size === 0) {
    return {
      code: "uploadEmpty",
      fallbackMessage:
        "That picture file looks empty! Please choose another one.",
    };
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return {
      code: "uploadTooBig",
      fallbackMessage:
        "That picture is too big! Please pick one smaller than 15 MB.",
    };
  }

  const ext = getFileExtension(file.name);
  const mime = file.type.toLowerCase().split(";")[0].trim();

  const validExt = ext ? ALLOWED_EXTENSIONS.has(ext) : false;
  const validMime = mime ? ALLOWED_MIME_TYPES.has(mime) : false;

  if ((ext && !validExt) || (mime && !validMime) || (!ext && !mime)) {
    return {
      code: "uploadInvalidType",
      fallbackMessage: "Please choose a JPG, JPEG, PNG, or WEBP picture!",
    };
  }

  return null;
}

export function validateImageFile(file: File): string | null {
  return validateImageFileCode(file)?.fallbackMessage ?? null;
}

export async function uploadImageToBackend(
  file: File,
): Promise<UploadImageResponse> {
  const validationFailure = validateImageFileCode(file);
  if (validationFailure) {
    throw new UploadRequestError(
      validationFailure.code,
      validationFailure.fallbackMessage,
    );
  }

  const formData = new FormData();
  formData.append("file", file, file.name || "picture.jpg");

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/images/upload`, {
      method: "POST",
      body: formData,
    });
  } catch {
    throw new UploadRequestError(
      "uploadNetworkError",
      "Oops! Guru couldn't reach the helper server. Please make sure the backend is running and try again!",
    );
  }

  let payload: Partial<UploadImageResponse> & { detail?: string } = {};
  try {
    payload = (await response.json()) as Partial<UploadImageResponse> & {
      detail?: string;
    };
  } catch {
    // Non-JSON error response handled below.
  }

  if (!response.ok || !payload.success || !payload.image_id) {
    const serverDetail =
      typeof payload.detail === "string" && payload.detail.trim()
        ? payload.detail
        : typeof payload.message === "string" && payload.message.trim()
          ? payload.message
          : null;
    if (serverDetail) {
      throw new UploadRequestError("uploadFailed", serverDetail, true);
    }
    throw new UploadRequestError(
      "uploadFailed",
      "Oops! We couldn't upload that picture. Please try again!",
    );
  }

  return {
    success: true,
    image_id: payload.image_id,
    filename: payload.filename ?? file.name,
    message: payload.message ?? "Yay! Your picture arrived safely!",
  };
}
