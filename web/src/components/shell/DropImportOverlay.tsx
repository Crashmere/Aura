import React from "react";
import { CloudUpload } from "lucide-react";
import { MotionPresence } from "../../core/motion";

export function DropImportOverlay({
  active,
  albumName,
}: {
  active: boolean;
  albumName?: string;
}) {
  return (
    <MotionPresence present={active}>
      {active && (
        <div className="drop-fullscreen-overlay">
          <div className="drop-card">
            <div className="drop-card-icon">
              <CloudUpload size={28} strokeWidth={1.6} />
            </div>
            <h2>
              {albumName
                ? `松开导入到相片集「${albumName}」`
                : "松开导入到 Aura 照片库"}
            </h2>
            <p>原件将通过 SHA-256 完整校验并自动去重</p>
            <span className="drop-card-formats">HEIC · RAW · JPEG · MOV · MP4 · LIVP</span>
          </div>
        </div>
      )}
    </MotionPresence>
  );
}
