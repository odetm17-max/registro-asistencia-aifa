import { KioskPage } from '../components/kiosk/KioskPage';

export function KioskApp() {
  return (
    <div className="kiosk-shell">
      <div className="kiosk-device">
        <KioskPage />
      </div>
    </div>
  );
}
