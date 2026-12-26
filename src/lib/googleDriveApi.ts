export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  webContentLink?: string;
  shared?: boolean;
}

export class DriveApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

const DRIVE_FILES_FIELDS =
  'files(id,name,mimeType,size,modifiedTime,webViewLink,webContentLink,shared)';
const DRIVE_SINGLE_FIELDS =
  'id,name,mimeType,size,modifiedTime,webViewLink,webContentLink,shared';

async function parseErrorResponse(res: Response, fallback: string): Promise<DriveApiError> {
  if (res.status === 401) {
    return new DriveApiError('Phiên đăng nhập Google Drive đã hết hạn. Vui lòng đăng nhập lại.', 401);
  }
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    return new DriveApiError(json.error?.message || fallback, res.status);
  } catch {
    return new DriveApiError(fallback, res.status);
  }
}

export async function listDriveFiles(accessToken: string): Promise<DriveFileItem[]> {
  const params = new URLSearchParams({
    q: 'trashed = false',
    orderBy: 'modifiedTime desc',
    pageSize: '25',
    fields: DRIVE_FILES_FIELDS,
  });

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Không thể tải danh sách tệp từ Google Drive.');
  }

  const data = (await res.json()) as { files?: DriveFileItem[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function shareDriveFileAnyone(
  accessToken: string,
  fileId: string
): Promise<DriveFileItem> {
  const permRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );

  if (!permRes.ok) {
    throw await parseErrorResponse(
      permRes,
      'Đã tải tệp nhưng chưa bật được quyền chia sẻ công khai qua liên kết.'
    );
  }

  const metaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=${DRIVE_SINGLE_FIELDS}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!metaRes.ok) {
    throw await parseErrorResponse(metaRes, 'Không thể đọc lại thông tin liên kết Google Drive.');
  }

  return (await metaRes.json()) as DriveFileItem;
}

export async function uploadApkKitToDrive(params: {
  accessToken: string;
  blob: Blob;
  fileName: string;
  description: string;
  makePublicLink: boolean;
}): Promise<DriveFileItem> {
  const { accessToken, blob, fileName, description, makePublicLink } = params;

  const metadata = {
    name: fileName,
    description,
    mimeType: 'application/zip',
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json; charset=UTF-8' })
  );
  form.append('file', blob, fileName);

  const uploadRes = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${DRIVE_SINGLE_FIELDS}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    }
  );

  if (!uploadRes.ok) {
    throw await parseErrorResponse(uploadRes, 'Không thể tải gói ứng dụng lên Google Drive.');
  }

  const uploaded = (await uploadRes.json()) as DriveFileItem;

  if (makePublicLink && uploaded.id) {
    try {
      return await shareDriveFileAnyone(accessToken, uploaded.id);
    } catch {
      // Return uploaded file even if public sharing is blocked by workspace policy
      return uploaded;
    }
  }

  return uploaded;
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok && res.status !== 204) {
    throw await parseErrorResponse(res, 'Không thể xóa tệp khỏi Google Drive.');
  }
}

export function formatDriveBytes(sizeStr?: string): string {
  const bytes = Number(sizeStr);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
