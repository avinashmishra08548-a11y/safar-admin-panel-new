import React, { useState, useEffect } from 'react';
import {
  Booking,
  BookingStatus,
  clampNumber,
  computeBookingVoucherCode,
  computeRideBoardingPin,
  formatINR,
} from '../types/safar';
import {
  X,
  Smartphone,
  MapPin,
  Calendar,
  Clock,
  KeyRound,
  UserCheck,
  Phone,
  Car,
  FileText,
  Lock,
  CheckCircle2,
  UserPlus,
  Database,
} from 'lucide-react';

interface CustomerMyRidesDrawerProps {
  booking: Booking;
  onClose: () => void;
  onOpenAssignDriver: (booking: Booking) => void;
  onOpenPickupOtp?: (booking: Booking) => void;
  onOpenCompleteBilling?: (booking: Booking) => void;
  onMarkCompleted: (
    booking: Booking,
    finalTaxes?: { tollTax: number; stateTax: number }
  ) => Promise<void>;
  onOpenInvoice: (booking: Booking) => void;
}

export const CustomerMyRidesDrawer: React.FC<CustomerMyRidesDrawerProps> = ({
  booking,
  onClose,
  onOpenAssignDriver,
  onOpenPickupOtp,
  onOpenCompleteBilling,
  onMarkCompleted,
  onOpenInvoice,
}) => {
  const [tollCharges, setTollCharges] = useState<number>(booking.tollTax ?? 0);
  const [stateTax, setStateTax] = useState<number>(booking.stateTax ?? 0);
  const [completing, setCompleting] = useState(false);

  useEffect(() => {
    setTollCharges(booking.tollTax ?? 0);
    setStateTax(booking.stateTax ?? 0);
  }, [booking.bookingId, booking.tollTax, booking.stateTax]);

  const hasDriver = Boolean(booking.driverName && booking.vehicleNumber);

  // Preserve minimum-fare protected totalFare while adding any toll/state tax delta
  const cleanToll = clampNumber(Number(tollCharges) || 0, 0, 500000);
  const cleanState = clampNumber(Number(stateTax) || 0, 0, 500000);
  const deltaTax =
    cleanToll - (booking.tollTax || 0) + (cleanState - (booking.stateTax || 0));
  const taxable = Math.max(
    0,
    booking.baseFare +
      booking.driverAllowance +
      cleanToll +
      cleanState +
      (booking.nightCharges || 0) -
      (booking.marketDiscount || 0)
  );
  const gstAmount = Math.round(taxable * 0.05);
  const rawRecomputed = taxable + gstAmount;
  const updatedTotalFare = Math.max(
    rawRecomputed,
    (booking.totalFare || 0) + Math.round(deltaTax * 1.05)
  );
  const remainingBalance =
    booking.status === 'Completed'
      ? 0
      : Math.max(0, updatedTotalFare - booking.advancePaid);

  const voucherCode =
    booking.voucherCode ||
    computeBookingVoucherCode(booking.bookingId, booking.status);
  const ridePin =
    booking.ridePin || computeRideBoardingPin(booking.bookingId);
  const shortTripCode = booking.tripType.toLowerCase().includes('one')
    ? 'ONEWAY'
    : booking.tripType.toLowerCase().includes('local')
      ? 'LOCAL'
      : booking.tripType.toLowerCase().includes('airport')
        ? 'AIRPORT'
        : 'ROUNDTRIP';

  const currentStepIndex =
    booking.status === 'Completed'
      ? 4
      : booking.status === 'Active'
        ? 3
        : hasDriver || booking.status === 'Driver Allotted'
          ? 2
          : 1;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
      <div className="safar-drawer-content bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 max-w-lg w-full h-full flex flex-col justify-between shadow-2xl overflow-y-auto">
        <div className="p-5 sm:p-6 space-y-5">
          {/* Header */}
          <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 border border-amber-300 flex items-center justify-center">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100 font-display">
                    safarindiacabs.com · Customer &apos;My Rides&apos; Mirror
                  </h2>
                  <span className="px-2 py-0.5 text-[10px] font-mono font-extrabold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                    <Database className="w-2.5 h-2.5" />
                    LIVE SYNC
                  </span>
                </div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Exact customer view with Voucher Code, Boarding PIN & Fare Breakdown
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Exact Customer 'My Rides' Card Mirror from safarindiacabs.com */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-950 shadow-sm p-5 space-y-4">
            {/* Row 1: Booking ID · Voucher Code · Boarding PIN Badge */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-lg font-extrabold font-mono text-slate-900 dark:text-white">
                    {booking.bookingCode || booking.bookingId}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-sm font-mono font-bold text-slate-600 dark:text-slate-300">
                    {voucherCode}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-mono font-extrabold text-xs">
                  <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                  <span>PIN {ridePin}</span>
                </span>
              </div>

              <div className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400">
                {booking.pickupDate} · {booking.pickupTime}
              </div>

              <div className="text-xs font-extrabold text-sky-800 dark:text-sky-300">
                {booking.paymentMode === 'Full Paid'
                  ? `100% Full Paid · ${formatINR(booking.advancePaid)}`
                  : `20% Advance Paid · ${formatINR(booking.advancePaid)}`}
              </div>

              <div className="pt-1">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold border ${
                    booking.status === 'Completed'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : booking.status === 'Cancelled'
                        ? 'bg-red-50 text-red-800 border-red-200'
                        : 'bg-sky-50 text-sky-900 border-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {booking.status === 'Completed'
                      ? 'Completed · GST Unlocked'
                      : hasDriver || booking.status === 'Driver Allotted'
                        ? 'Driver Assigned · Upcoming'
                        : 'Confirmed · Upcoming'}
                  </span>
                </span>
              </div>
            </div>

            {/* 4-Step Customer Progress Stepper (1. Confirmed -> 2. Driver Assigned -> 3. Pickup Ready -> 4. Completed) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-4 gap-2 text-center">
              {[
                { step: 1, label: 'Confirmed' },
                { step: 2, label: 'Driver Assigned' },
                { step: 3, label: 'Pickup Ready' },
                { step: 4, label: 'Completed' },
              ].map((item) => {
                const isDone = currentStepIndex > item.step || (item.step === 1 && currentStepIndex >= 1) || (item.step === 4 && booking.status === 'Completed');
                const isCurrent =
                  (item.step === 2 && currentStepIndex === 1) ||
                  (item.step === 3 && currentStepIndex === 2) ||
                  (item.step === 4 && currentStepIndex === 3);
                return (
                  <div
                    key={item.step}
                    className="flex flex-col items-center gap-1"
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold ${
                        isDone
                          ? 'bg-emerald-600 text-white'
                          : isCurrent
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-white dark:bg-slate-800 text-slate-400 border border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {isDone ? '✓' : item.step}
                    </div>
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 leading-tight">
                      {item.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Pickup, Drop, Vehicle, Ride Date, Pickup Time & Billed Distance */}
            <div className="space-y-2.5 text-xs pt-1">
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                <span>{booking.pickupCity}</span>
                <span className="text-slate-400">→</span>
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                <span>{booking.dropCity}</span>
              </div>

              <div className="pl-3 border-l-2 border-slate-200 dark:border-slate-800 space-y-1 text-slate-700 dark:text-slate-300">
                <div>
                  <strong className="text-slate-900 dark:text-white">
                    Pickup Location:
                  </strong>{' '}
                  {booking.pickupCity}
                </div>
                <div>
                  <strong className="text-slate-900 dark:text-white">
                    Drop Location:
                  </strong>{' '}
                  {booking.dropCity}
                </div>
                <div>
                  <strong className="text-slate-900 dark:text-white">
                    Vehicle:
                  </strong>{' '}
                  {booking.vehicleTypeRaw || booking.vehicleCategory}{' '}
                  <span className="text-slate-500 font-mono">
                    ({shortTripCode})
                  </span>
                </div>
              </div>

              <div className="space-y-1 pt-1 text-slate-700 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    <strong>Ride Date:</strong> {booking.pickupDate}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    <strong>Pickup Time:</strong> {booking.pickupTime}
                  </span>
                </div>
                <div className="pt-0.5 text-slate-700 dark:text-slate-300">
                  Billed Distance:{' '}
                  <strong className="text-slate-900 dark:text-white font-mono">
                    {booking.distanceKm} KM
                  </strong>
                </div>
              </div>
            </div>

            {/* Itemized Fare Box (Base Cab Fare, Extra KM, Driver Allowance, Toll, State Tax, Total, Balance) */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400 font-bold">
                  Base Cab Fare ({booking.bookedDistanceKm || booking.distanceKm} KM):
                </span>
                <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                  {formatINR(booking.baseFare)}
                </span>
              </div>
              {Number(booking.extraKm || 0) > 0 && Number(booking.extraKmCharge || 0) > 0 && (
                <div className="flex items-center justify-between text-[#2463EB] dark:text-blue-400">
                  <span className="font-bold">
                    Extra KM ({booking.extraKm} KM × ₹{booking.extraKmRate || booking.perKmRate}/KM):
                  </span>
                  <span className="font-mono font-extrabold">
                    + {formatINR(booking.extraKmCharge || 0)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400 font-bold">
                  Driver Allowance ({booking.tripDays}{' '}
                  {booking.tripDays > 1 ? 'Days' : 'Day'}):
                </span>
                <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                  {formatINR(booking.driverAllowance)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400 font-bold">
                  Highway FASTag Toll Tax:
                </span>
                <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                  {cleanToll > 0 ? formatINR(cleanToll) : 'As per actuals'}
                </span>
              </div>
              {cleanState > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400 font-bold">
                    State Permit Tax:
                  </span>
                  <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                    {formatINR(cleanState)}
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-sm">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  Total Fare (Incl. 5% GST):
                </span>
                <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                  {formatINR(updatedTotalFare)}
                </span>
              </div>
              <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-bold">
                <span>20% Advance Paid Online:</span>
                <span className="font-mono font-extrabold">
                  {formatINR(booking.advancePaid)}
                </span>
              </div>
              <div className="flex items-center justify-between text-amber-800 dark:text-amber-300 font-extrabold">
                <span>Balance Payable During Ride:</span>
                <span className="font-mono text-sm">
                  {formatINR(remainingBalance)}
                </span>
              </div>
            </div>

            {/* Assigned Chauffeur & Cab Details */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  Assigned Chauffeur & Cab Details
                </span>
                <button
                  type="button"
                  onClick={() => onOpenAssignDriver(booking)}
                  className="text-xs font-extrabold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  {hasDriver ? 'Edit Driver' : 'Assign Driver Now'}
                </button>
              </div>

              {hasDriver ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Chauffeur Name
                      </div>
                      <div className="font-extrabold text-slate-900 dark:text-slate-100">
                        {booking.driverName}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Driver Mobile
                      </div>
                      <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {booking.driverPhone}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <Car className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" />
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Vehicle Registration & Model
                      </div>
                      <div className="font-mono font-extrabold text-slate-900 dark:text-amber-400">
                        {booking.vehicleNumber} ·{' '}
                        {booking.vehicleModel || booking.vehicleCategory}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-2 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                  <span>Chauffeur details will be shared prior to pickup.</span>
                  <button
                    type="button"
                    onClick={() => onOpenAssignDriver(booking)}
                    className="px-3 py-1.5 bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 rounded-lg font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Allot Driver</span>
                  </button>
                </div>
              )}
            </div>

            {/* Post-Trip Toll & State Tax Inputs + GST Invoice Unlock Section */}
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                Post-Trip Toll & State Tax (`toll_charges` & `state_tax`)
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Toll Charges (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500000}
                    value={tollCharges}
                    onChange={(e) => setTollCharges(Number(e.target.value) || 0)}
                    className="w-full px-2.5 py-1.5 font-mono font-extrabold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    State Tax (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500000}
                    value={stateTax}
                    onChange={(e) => setStateTax(Number(e.target.value) || 0)}
                    className="w-full px-2.5 py-1.5 font-mono font-extrabold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {booking.status === 'Completed' ? (
                <button
                  type="button"
                  onClick={() => onOpenInvoice(booking)}
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  <FileText className="w-4 h-4" />
                  <span>
                    Download Final GST Tax Invoice & PDF (
                    {booking.invoiceNumber || 'SAC 996412'})
                  </span>
                </button>
              ) : (
                <div className="space-y-2.5">
                  <div className="w-full py-2.5 px-3 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold rounded-xl flex items-center justify-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      GST Tax Invoice & PDF Download unlocks only when status becomes &apos;Completed&apos;
                    </span>
                  </div>
                  {booking.status !== ('Cancelled' as BookingStatus) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {booking.status !== 'Active' && onOpenPickupOtp && (
                        <button
                          type="button"
                          onClick={() => onOpenPickupOtp(booking)}
                          className="w-full py-2.5 px-3 bg-[#2463EB] hover:bg-blue-700 text-white text-xs font-extrabold rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <KeyRound className="w-4 h-4" />
                          <span>Verify Pickup OTP</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={completing}
                        onClick={async () => {
                          if (onOpenCompleteBilling) {
                            onOpenCompleteBilling({
                              ...booking,
                              tollTax: cleanToll,
                              stateTax: cleanState,
                            });
                            return;
                          }
                          setCompleting(true);
                          try {
                            await onMarkCompleted(booking, {
                              tollTax: cleanToll,
                              stateTax: cleanState,
                            });
                          } finally {
                            setCompleting(false);
                          }
                        }}
                        className={`w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs ${
                          booking.status === 'Active' || !onOpenPickupOtp
                            ? 'sm:col-span-2'
                            : ''
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {completing
                            ? 'Updating Supabase...'
                            : 'Complete Ride & Final Bill'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            Close Preview
          </button>
        </div>
      </div>
    </div>
  );
};
