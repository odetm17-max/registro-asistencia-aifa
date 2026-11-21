import { KioskPage } from '../components/kiosk/KioskPage';

export function KioskApp() {
  return (
    <div className="flex min-h-screen justify-center bg-[#F8FAFC] md:items-center md:py-8">
      <div className="mx-auto min-h-screen w-full max-w-md bg-white shadow-2xl md:min-h-[calc(100vh-4rem)] md:overflow-hidden md:rounded-3xl">
        <KioskPage />
      </div>
    </div>
  );
}
