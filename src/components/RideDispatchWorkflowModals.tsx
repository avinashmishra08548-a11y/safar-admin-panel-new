import React, { useEffect, useMemo, useState } from 'react';
import {
  Booking,
  OFFICIAL_GSTIN,
  OFFICIAL_SAC_CODE,
  clampNumber,
  computeRideBoardingPin,
  formatINR,
} from '../types/safar';
import {
  X,
  KeyRound,
  ShieldCheck,
  AlertTriangle,
  Car,
  Gauge,
  CheckCircle2,
  Receipt,
  Calculator,
  UserPlus,
  Eye,
  EyeOff,
  MapPin,
  Navigation,
  IndianRupee,
  FileCheck2,
} from 'lucide-react';

/* ============================================================================
 * 1. ADMIN PICKUP OTP VERIFICATION MODAL (STAGE 3: PICKUP READY / RIDE START)
 * ========================================================================== */

export interface PickupOtpConfirmPayload {
  otpCode: string;
  usedAdminOverride: boolean;
  overrideReason?: string;
  startOdometerKm?: number;
}

interface PickupOtpVerifyModalProps {
  booking: Booking;
  onClose: () => void;
  onOpenAssignDriver: (booking: Booking) => void;
  onConfirmPickupOtp: (
    booking: Booking,
    payload: PickupOtpConfirmPayload
  ) => Promise<void>;
}

export const PickupOtpVerifyModal: React.FC<PickupOtpVerifyModalProps> = ({
  booking,
  onClose,
  onOpenAssignDriver,
  onConfirmPickupOtp,
}) => {
  const expectedPin = useMemo(
    () =>
      String(
        booking.ridePin || computeRideBoardingPin(booking.bookingId)
      ).replace(/\D/g, '').slice(0, 4) || computeRideBoardingPin(booking.bookingId),
    [booking.bookingId, booking.ridePin]
  );

  const [otpInput, setOtpInput] = useState('');
  const [startOdometerInput, setStartOdometerInput] = useState<string>(
    booking.startOdometerKm ? String(booking.startOdometerKm) : ''
  );
  const [showExpectedPin, setShowExpectedPin] = useState(false);
  const [useOverride, setUseOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const hasDriver = Boolean(booking.driverName && booking.vehicleNumber);
  const cleanedOtp = otpInput.replace(/\D/g, '').slice(0, 4);
  const isOtpExactMatch = cleanedOtp.length === 4 && cleanedOtp === expectedPin;

  useEffect(() => {
    setErrorMsg(null);
  }, [otpInput, useOverride, overrideReason]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!useOverride) {
      if (cleanedOtp.length !== 4) {
        setErrorMsg('Please enter the 4-digit Pickup OTP shared by the customer.');
        return;
      }
      if (cleanedOtp !== expectedPin) {
        setErrorMsg(
          'Incorrect Pickup OTP. Please ask the customer to check the 4-digit PIN on their My Rides card and try again.'
        );
        return;
      }
    } else if (overrideReason.trim().length < 5) {
      setErrorMsg(
        'Please enter a brief audit reason (min. 5 characters) for Admin OTP override.'
      );
      return;
    }

    const parsedStartOdo = startOdometerInput.trim()
      ? Math.max(0, Math.round(Number(startOdometerInput) || 0))
      : undefined;

    setSubmitting(true);
    try {
      await onConfirmPickupOtp(booking, {
        otpCode: useOverride ? expectedPin : cleanedOtp,
        usedAdminOverride: useOverride,
        overrideReason: useOverride ? overrideReason.trim() : undefined,
        startOdometerKm:
          parsedStartOdo && parsedStartOdo > 0 ? parsedStartOdo : undefined,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to verify Pickup OTP. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="safar-modal-content bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl my-6">
        {/* Enterprise Navy Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-[#142B4A] text-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center">
              <KeyRound className="w-4.5 h-4.5 text-amber-300" />
            </div>
            <div>
              <h2 className="text-base font-bold font-display">
                Verify Customer Pickup OTP
              </h2>
              <p className="text-xs text-slate-300">
                Stage 3: Pickup Ready & Trip Start · {booking.bookingCode || booking.bookingId}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Ride & Customer Summary */}
          <div className="p-3.5 rounded-xl bg-[#F5F7FB] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-800 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#172033] dark:text-white text-sm">
                {booking.customerName}
              </span>
              <span className="font-mono font-semibold text-[#2463EB] dark:text-blue-400">
                {booking.customerPhone}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[#172033] dark:text-slate-200 font-semibold">
              <MapPin className="w-3.5 h-3.5 text-[#0F9D91] shrink-0" />
              <span>
                {booking.pickupCity} → {booking.dropCity}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-slate-400 pt-1 border-t border-[#E2E8F0] dark:border-slate-800">
              <span>
                Pickup: {booking.pickupDate} · {booking.pickupTime}
              </span>
              <span className="font-mono font-semibold text-[#172033] dark:text-slate-200">
                Booked: {booking.bookedDistanceKm || booking.distanceKm} KM
              </span>
            </div>
          </div>

          {/* Driver Readiness Check */}
          {hasDriver ? (
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <Car className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <div className="truncate">
                  <div className="font-bold text-emerald-950 dark:text-emerald-200 truncate">
                    {booking.driverName} · {booking.vehicleNumber}
                  </div>
                  <div className="text-[11px] text-emerald-800 dark:text-emerald-400 font-mono">
                    {booking.driverPhone} · {booking.vehicleModel}
                  </div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-bold text-[10px] shrink-0">
                Driver Ready
              </span>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  No driver is allotted yet. You can allot a driver first or proceed directly if coordinated over phone.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAssignDriver(booking);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[#142B4A] text-white font-bold text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <UserPlus className="w-3 h-3" />
                <span>Assign</span>
              </button>
            </div>
          )}

          {/* OTP Entry Block */}
          {!useOverride && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pickup-otp-input"
                  className="text-xs font-bold text-[#172033] dark:text-slate-200"
                >
                  Enter Customer&apos;s 4-Digit Pickup OTP / Boarding PIN *
                </label>
                <button
                  type="button"
                  onClick={() => setShowExpectedPin((v) => !v)}
                  className="text-[11px] font-semibold text-[#64748B] hover:text-[#142B4A] dark:hover:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  {showExpectedPin ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Hide Ref PIN</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      <span>Verify Ref PIN</span>
                    </>
                  )}
                </button>
              </div>

              {showExpectedPin && (
                <div className="px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 flex items-center justify-between">
                  <span>Customer My Rides Boarding PIN:</span>
                  <span className="font-mono font-extrabold text-sm tracking-widest">
                    {expectedPin}
                  </span>
                </div>
              )}

              <div className="relative">
                <input
                  id="pickup-otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={4}
                  value={cleanedOtp}
                  onChange={(e) =>
                    setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                  placeholder="• • • •"
                  className={`w-full py-3.5 px-4 text-center font-mono text-2xl font-extrabold tracking-[0.65em] rounded-xl border-2 bg-[#F5F7FB] dark:bg-slate-950 text-[#172033] dark:text-white focus:outline-none transition-colors ${
                    isOtpExactMatch
                      ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : cleanedOtp.length === 4
                        ? 'border-red-400 bg-red-50/30'
                        : 'border-[#CBD5E1] dark:border-slate-700 focus:border-[#2463EB]'
                  }`}
                />
                {isOtpExactMatch && (
                  <div className="mt-1.5 flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="w-4 h-4" />
                    <span>OTP Matched! Ready to start Pickup & Ride.</span>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-[#64748B] dark:text-slate-400 leading-relaxed">
                Ask the driver/customer for the 4-digit PIN displayed in the customer&apos;s{' '}
                <strong>My Rides</strong> screen. Once verified, the customer sees{' '}
                <strong>3. Pickup Ready</strong> active and you can proceed to{' '}
                <strong>Complete Ride & Final Billing</strong>.
              </p>
            </div>
          )}

          {/* Optional Start Odometer KM */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-800 space-y-1.5">
            <label
              htmlFor="start-odo-km"
              className="flex items-center justify-between text-xs font-bold text-[#172033] dark:text-slate-200"
            >
              <span className="inline-flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-[#2463EB]" />
                <span>Start Odometer Reading (KM)</span>
              </span>
              <span className="text-[10px] font-semibold text-[#64748B]">
                Optional · Auto-calculates Extra KM at completion
              </span>
            </label>
            <input
              id="start-odo-km"
              type="number"
              min={0}
              max={9999999}
              value={startOdometerInput}
              onChange={(e) => setStartOdometerInput(e.target.value)}
              placeholder="e.g. 48250"
              className="w-full px-3 py-2 text-xs font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white focus:outline-none focus:border-[#2463EB]"
            />
          </div>

          {/* Emergency Admin Override Toggle */}
          <div className="pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#64748B] dark:text-slate-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useOverride}
                onChange={(e) => setUseOverride(e.target.checked)}
                className="rounded border-slate-300 text-[#2463EB] focus:ring-[#2463EB]"
              />
              <span>Customer unable to share OTP? Use Admin Verified Override</span>
            </label>
            {useOverride && (
              <input
                type="text"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Reason (e.g. Verified customer over phone call at pickup)"
                className="mt-2 w-full px-3 py-2 text-xs bg-amber-50/60 dark:bg-slate-950 border border-amber-300 dark:border-amber-700 rounded-lg text-[#172033] dark:text-white focus:outline-none"
              />
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#64748B] hover:text-[#172033] dark:text-slate-300 bg-[#F5F7FB] dark:bg-slate-800 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-bold text-white bg-[#2463EB] hover:bg-blue-700 disabled:opacity-60 rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>
                {submitting
                  ? 'Verifying & Syncing...'
                  : 'Verify OTP & Mark Pickup Ready'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. ENTERPRISE TRIP COMPLETION & FINAL BILLING SETTLEMENT MODAL
 *    (Extra KM Auto-Adjustment + Customer Toll + State Tax + Parking + GST Bill)
 * ========================================================================== */

export interface CompleteRideBillingPayload {
  bookedDistanceKm: number;
  actualTotalDistanceKm: number;
  extraKm: number;
  extraKmRate: number;
  extraKmCharge: number;
  startOdometerKm?: number;
  endOdometerKm?: number;
  baseCabFare: number;
  driverAllowance: number;
  tollTax: number;
  stateTax: number;
  parkingCharges: number;
  nightCharges: number;
  marketDiscount: number;
  includeGst: boolean;
  gstAmount: number;
  finalTotalFare: number;
  advancePaid: number;
  finalSettledAmount: number;
  balanceAmount: number;
  markFullySettled: boolean;
  paymentSettlementMode: string;
  billingNote: string;
}

interface CompleteRideBillingModalProps {
  booking: Booking;
  onClose: () => void;
  onCompleteRideWithBill: (
    booking: Booking,
    payload: CompleteRideBillingPayload
  ) => Promise<void>;
}

const SETTLEMENT_MODES = [
  'Cash Collected by Driver',
  'UPI / QR Paid to Company',
  'Cashfree Online Settled',
  'Bank Transfer / Corporate Billing',
] as const;

export const CompleteRideBillingModal: React.FC<
  CompleteRideBillingModalProps
> = ({ booking, onClose, onCompleteRideWithBill }) => {
  const initialBookedKm = Math.max(
    1,
    Math.round(booking.bookedDistanceKm || booking.distanceKm || 1)
  );
  const initialExtraKm = Math.max(0, Math.round(booking.extraKm || 0));
  const initialExtraRate = Math.max(
    5,
    Math.round(booking.extraKmRate || booking.perKmRate || 13)
  );

  // If booking already had extraKm rolled into baseFare earlier, separate cleanly
  const initialBookedBaseFare = Math.max(0, Math.round(booking.baseFare || 0));

  const [bookedKm, setBookedKm] = useState<number>(initialBookedKm);
  const [startOdo, setStartOdo] = useState<string>(
    booking.startOdometerKm ? String(booking.startOdometerKm) : ''
  );
  const [endOdo, setEndOdo] = useState<string>(
    booking.endOdometerKm ? String(booking.endOdometerKm) : ''
  );
  const [extraKm, setExtraKm] = useState<number>(initialExtraKm);
  const [extraKmRate, setExtraKmRate] = useState<number>(initialExtraRate);

  const [baseCabFare, setBaseCabFare] = useState<number>(initialBookedBaseFare);
  const [driverAllowance, setDriverAllowance] = useState<number>(
    Math.max(0, Math.round(booking.driverAllowance || 0))
  );
  const [tollTax, setTollTax] = useState<number>(
    Math.max(0, Math.round(booking.tollTax || 0))
  );
  const [stateTax, setStateTax] = useState<number>(
    Math.max(0, Math.round(booking.stateTax || 0))
  );
  const [parkingCharges, setParkingCharges] = useState<number>(
    Math.max(0, Math.round(booking.parkingCharges || 0))
  );
  const [nightCharges, setNightCharges] = useState<number>(
    Math.max(0, Math.round(booking.nightCharges || 0))
  );
  const [marketDiscount, setMarketDiscount] = useState<number>(
    Math.max(0, Math.round(booking.marketDiscount || 0))
  );

  const [includeGst, setIncludeGst] = useState<boolean>(true);
  const [markFullySettled, setMarkFullySettled] = useState<boolean>(true);
  const [settlementMode, setSettlementMode] = useState<string>(
    booking.paymentSettlementMode || SETTLEMENT_MODES[0]
  );
  const [billingNote, setBillingNote] = useState<string>(
    booking.internalNotes || ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Auto-calculate Extra KM whenever valid Start & End Odometer readings are provided
  const handleOdometerChange = (nextStart: string, nextEnd: string) => {
    setStartOdo(nextStart);
    setEndOdo(nextEnd);
    const s = Number(nextStart);
    const e = Number(nextEnd);
    if (nextStart.trim() && nextEnd.trim() && Number.isFinite(s) && Number.isFinite(e) && e >= s) {
      const actualDriven = Math.round(e - s);
      const computedExtra = Math.max(0, actualDriven - Math.max(1, bookedKm));
      setExtraKm(computedExtra);
    }
  };

  const cleanBookedKm = clampNumber(bookedKm, 1, 50000);
  const cleanExtraKm = clampNumber(extraKm, 0, 50000);
  const cleanExtraRate = clampNumber(extraKmRate, 5, 500);
  const extraKmCharge = cleanExtraKm * cleanExtraRate;
  const actualTotalKm = cleanBookedKm + cleanExtraKm;

  const cleanBase = clampNumber(baseCabFare, 0, 5000000);
  const cleanDa = clampNumber(driverAllowance, 0, 500000);
  const cleanToll = clampNumber(tollTax, 0, 500000);
  const cleanState = clampNumber(stateTax, 0, 500000);
  const cleanParking = clampNumber(parkingCharges, 0, 500000);
  const cleanNight = clampNumber(nightCharges, 0, 500000);
  const cleanDiscount = clampNumber(marketDiscount, 0, 500000);

  const taxableSubtotal = Math.max(
    0,
    cleanBase +
      extraKmCharge +
      cleanDa +
      cleanToll +
      cleanState +
      cleanParking +
      cleanNight -
      cleanDiscount
  );

  const gstAmount = includeGst ? Math.round(taxableSubtotal * 0.05) : 0;
  const cgst = Math.round(gstAmount / 2);
  const sgst = gstAmount - cgst;
  const finalTotalFare = taxableSubtotal + gstAmount;

  const originalAdvance = Math.max(0, Math.round(booking.advancePaid || 0));
  const netPayableAfterAdvance = Math.max(0, finalTotalFare - originalAdvance);
  const finalSettledAmount = markFullySettled
    ? finalTotalFare
    : Math.min(finalTotalFare, originalAdvance);
  const balanceAmount = markFullySettled ? 0 : netPayableAfterAdvance;

  const invoiceNoPreview =
    booking.invoiceNumber && booking.invoiceNumber.startsWith('INV-')
      ? booking.invoiceNumber
      : `INV-SIC${booking.bookingId.replace(/^SIC-?/i, '') || '2608'}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedStartOdo = startOdo.trim()
      ? Math.max(0, Math.round(Number(startOdo) || 0))
      : undefined;
    const parsedEndOdo = endOdo.trim()
      ? Math.max(0, Math.round(Number(endOdo) || 0))
      : undefined;

    if (
      parsedStartOdo !== undefined &&
      parsedEndOdo !== undefined &&
      parsedEndOdo < parsedStartOdo
    ) {
      setErrorMsg('End Odometer reading cannot be less than Start Odometer reading.');
      return;
    }

    setSubmitting(true);
    try {
      await onCompleteRideWithBill(booking, {
        bookedDistanceKm: cleanBookedKm,
        actualTotalDistanceKm: actualTotalKm,
        extraKm: cleanExtraKm,
        extraKmRate: cleanExtraRate,
        extraKmCharge,
        startOdometerKm:
          parsedStartOdo && parsedStartOdo > 0 ? parsedStartOdo : undefined,
        endOdometerKm:
          parsedEndOdo && parsedEndOdo > 0 ? parsedEndOdo : undefined,
        baseCabFare: cleanBase,
        driverAllowance: cleanDa,
        tollTax: cleanToll,
        stateTax: cleanState,
        parkingCharges: cleanParking,
        nightCharges: cleanNight,
        marketDiscount: cleanDiscount,
        includeGst,
        gstAmount,
        finalTotalFare,
        advancePaid: originalAdvance,
        finalSettledAmount,
        balanceAmount,
        markFullySettled,
        paymentSettlementMode: settlementMode,
        billingNote: billingNote.trim(),
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to complete trip and publish final bill.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="safar-modal-content bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-2xl max-w-5xl w-full overflow-hidden shadow-2xl my-6">
        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 bg-[#142B4A] text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center">
              <Receipt className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold font-display">
                Complete Ride &amp; Final Billing Settlement
              </h2>
              <p className="text-xs text-slate-300">
                {booking.bookingCode || booking.bookingId} · {booking.customerName} ({booking.pickupCity} → {booking.dropCity}) · Invoice {invoiceNoPreview}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[84vh] overflow-y-auto">
          <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* LEFT COLUMN: Editable Extra KM, Odometer, Toll, State Tax, Parking & Settlement */}
            <div className="lg:col-span-7 space-y-4">
              {/* 1. Distance & Extra KM Adjustment Card */}
              <div className="p-4 rounded-xl bg-[#F5F7FB] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-[#142B4A] dark:text-white uppercase tracking-wide">
                    <Gauge className="w-4 h-4 text-[#2463EB]" />
                    <span>1. Distance &amp; Extra KM Adjustment</span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[11px] font-mono font-bold text-[#2463EB] dark:text-blue-300">
                    Total Billed: {actualTotalKm} KM
                  </span>
                </div>

                {/* Optional Odometer Auto-Calculator */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                      Booked / Included KM
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={bookedKm}
                      onChange={(e) =>
                        setBookedKm(Math.max(1, Number(e.target.value) || 1))
                      }
                      className="w-full px-2.5 py-2 font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                      Start Odometer (Optional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={startOdo}
                      onChange={(e) => handleOdometerChange(e.target.value, endOdo)}
                      placeholder="e.g. 48250"
                      className="w-full px-2.5 py-2 font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                      End Odometer (Optional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={endOdo}
                      onChange={(e) => handleOdometerChange(startOdo, e.target.value)}
                      placeholder="e.g. 48385"
                      className="w-full px-2.5 py-2 font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                    />
                  </div>
                </div>

                {/* Direct Extra KM + Rate per KM */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs">
                  <div>
                    <label className="block text-[11px] font-extrabold text-[#172033] dark:text-slate-200 mb-1">
                      Extra KM Driven
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50000}
                      value={extraKm}
                      onChange={(e) =>
                        setExtraKm(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full px-2.5 py-2 font-mono font-extrabold bg-white dark:bg-slate-900 border-2 border-[#2463EB]/40 focus:border-[#2463EB] rounded-lg text-[#172033] dark:text-white focus:outline-none"
                    />
                    <div className="flex items-center gap-1 mt-1.5">
                      {[0, 10, 25, 50].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            setExtraKm(preset === 0 ? 0 : cleanExtraKm + preset)
                          }
                          className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 text-[10px] font-mono font-bold text-[#172033] dark:text-slate-300 hover:border-[#2463EB] cursor-pointer"
                        >
                          {preset === 0 ? 'Reset' : `+${preset}`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-extrabold text-[#172033] dark:text-slate-200 mb-1">
                      Extra KM Rate (₹ / KM)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={500}
                      value={extraKmRate}
                      onChange={(e) =>
                        setExtraKmRate(Math.max(5, Number(e.target.value) || 5))
                      }
                      className="w-full px-2.5 py-2 font-mono font-extrabold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                      Auto Extra KM Charge
                    </label>
                    <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 font-mono font-extrabold text-sm text-emerald-800 dark:text-emerald-300">
                      + {formatINR(extraKmCharge)}
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Customer Toll, State Tax, Parking & Fare Components */}
              <div className="p-4 rounded-xl bg-[#F5F7FB] dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-800 space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#142B4A] dark:text-white uppercase tracking-wide">
                  <IndianRupee className="w-4 h-4 text-[#0F9D91]" />
                  <span>2. Customer Toll Tax, State Tax &amp; Trip Actuals</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  {/* Highlighted Customer Toll Field */}
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[11px] font-extrabold text-amber-800 dark:text-amber-300 mb-1">
                      Toll Tax Collected (₹) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500000}
                      value={tollTax}
                      onChange={(e) =>
                        setTollTax(Math.max(0, Number(e.target.value) || 0))
                      }
                      placeholder="Enter FASTag / Toll ₹"
                      className="w-full px-2.5 py-2 font-mono font-extrabold bg-amber-50/70 dark:bg-amber-950/30 border-2 border-amber-400/70 focus:border-amber-500 rounded-lg text-[#172033] dark:text-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                      State / Border Tax (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500000}
                      value={stateTax}
                      onChange={(e) =>
                        setStateTax(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full px-2.5 py-2 font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                      Parking / Airport / Wait (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500000}
                      value={parkingCharges}
                      onChange={(e) =>
                        setParkingCharges(
                          Math.max(0, Number(e.target.value) || 0)
                        )
                      }
                      className="w-full px-2.5 py-2 font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                      Base Cab Fare (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={5000000}
                      value={baseCabFare}
                      onChange={(e) =>
                        setBaseCabFare(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full px-2.5 py-2 font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                      Driver Allowance (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500000}
                      value={driverAllowance}
                      onChange={(e) =>
                        setDriverAllowance(
                          Math.max(0, Number(e.target.value) || 0)
                        )
                      }
                      className="w-full px-2.5 py-2 font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                      Night Charges (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={500000}
                      value={nightCharges}
                      onChange={(e) =>
                        setNightCharges(
                          Math.max(0, Number(e.target.value) || 0)
                        )
                      }
                      className="w-full px-2.5 py-2 font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                    />
                  </div>

                  <div className="col-span-2 sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-bold text-emerald-700 dark:text-emerald-400 mb-1">
                        Discount / Rebate (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={500000}
                        value={marketDiscount}
                        onChange={(e) =>
                          setMarketDiscount(
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        className="w-full px-2.5 py-2 font-mono font-bold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                        Final Payment Collection Mode
                      </label>
                      <select
                        value={settlementMode}
                        onChange={(e) => setSettlementMode(e.target.value)}
                        className="w-full px-2.5 py-2 font-semibold bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                      >
                        {SETTLEMENT_MODES.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* GST & Settlement Toggles */}
                <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                  <label className="inline-flex items-center gap-2 font-semibold text-[#172033] dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeGst}
                      onChange={(e) => setIncludeGst(e.target.checked)}
                      className="rounded border-slate-300 text-[#2463EB] focus:ring-[#2463EB]"
                    />
                    <span>Apply 5% GST (SAC {OFFICIAL_SAC_CODE})</span>
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={markFullySettled}
                      onChange={(e) => setMarkFullySettled(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>Mark Full Bill Paid (₹0 Due on Invoice)</span>
                  </label>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-400 mb-1">
                    Trip / Billing Remarks (Optional)
                  </label>
                  <input
                    type="text"
                    value={billingNote}
                    onChange={(e) => setBillingNote(e.target.value)}
                    placeholder="e.g. Toll receipts verified; extra 18 KM for local sightseeing"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Live Professional Company Invoice Preview */}
            <div className="lg:col-span-5 flex flex-col justify-between gap-4">
              <div className="rounded-2xl border-2 border-[#142B4A]/20 dark:border-slate-700 bg-white dark:bg-slate-950 overflow-hidden shadow-xs">
                <div className="px-4 py-3 bg-[#142B4A] text-white flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Calculator className="w-4 h-4 text-amber-300" />
                    <span>Live Customer Bill Preview</span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-300">
                    GSTIN {OFFICIAL_GSTIN}
                  </span>
                </div>

                <div className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-[#172033] dark:text-slate-200">
                    <span>Base Cab Fare ({cleanBookedKm} KM)</span>
                    <span className="font-mono font-bold">
                      {formatINR(cleanBase)}
                    </span>
                  </div>

                  {cleanExtraKm > 0 && (
                    <div className="flex items-center justify-between text-[#2463EB] dark:text-blue-400 font-semibold bg-blue-50/70 dark:bg-blue-950/40 px-2 py-1 rounded-lg -mx-2">
                      <span>
                        Extra Distance ({cleanExtraKm} KM × ₹{cleanExtraRate}/KM)
                      </span>
                      <span className="font-mono font-extrabold">
                        + {formatINR(extraKmCharge)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[#172033] dark:text-slate-200">
                    <span>Driver Allowance ({booking.tripDays}d)</span>
                    <span className="font-mono font-bold">
                      {formatINR(cleanDa)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[#172033] dark:text-slate-200">
                    <span>Highway FASTag Toll Tax</span>
                    <span className="font-mono font-bold">
                      {formatINR(cleanToll)}
                    </span>
                  </div>

                  {cleanState > 0 && (
                    <div className="flex items-center justify-between text-[#172033] dark:text-slate-200">
                      <span>State Permit / Border Tax</span>
                      <span className="font-mono font-bold">
                        {formatINR(cleanState)}
                      </span>
                    </div>
                  )}

                  {cleanParking > 0 && (
                    <div className="flex items-center justify-between text-[#172033] dark:text-slate-200">
                      <span>Parking / Airport / Waiting</span>
                      <span className="font-mono font-bold">
                        {formatINR(cleanParking)}
                      </span>
                    </div>
                  )}

                  {cleanNight > 0 && (
                    <div className="flex items-center justify-between text-[#172033] dark:text-slate-200">
                      <span>Night Driving Allowance</span>
                      <span className="font-mono font-bold">
                        {formatINR(cleanNight)}
                      </span>
                    </div>
                  )}

                  {cleanDiscount > 0 && (
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                      <span>Less: Promotional Discount</span>
                      <span className="font-mono font-bold">
                        - {formatINR(cleanDiscount)}
                      </span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-dashed border-[#CBD5E1] dark:border-slate-700 flex items-center justify-between font-bold text-[#172033] dark:text-white">
                    <span>Taxable Sub-Total</span>
                    <span className="font-mono">{formatINR(taxableSubtotal)}</span>
                  </div>

                  {includeGst && (
                    <div className="space-y-1 text-[11px] text-[#64748B] dark:text-slate-400">
                      <div className="flex items-center justify-between">
                        <span>CGST @ 2.5%</span>
                        <span className="font-mono">{formatINR(cgst)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>SGST @ 2.5%</span>
                        <span className="font-mono">{formatINR(sgst)}</span>
                      </div>
                    </div>
                  )}

                  <div className="pt-2.5 border-t-2 border-[#142B4A]/20 dark:border-slate-700 flex items-center justify-between text-base font-extrabold text-[#142B4A] dark:text-white">
                    <span>Final Grand Total</span>
                    <span className="font-mono">{formatINR(finalTotalFare)}</span>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-bold">
                      <span>Advance Paid Earlier:</span>
                      <span className="font-mono">
                        {formatINR(originalAdvance)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#172033] dark:text-slate-200 font-bold">
                      <span>
                        {markFullySettled
                          ? `Final Settled (${settlementMode}):`
                          : 'Remaining Payable by Customer:'}
                      </span>
                      <span className="font-mono">
                        {formatINR(
                          markFullySettled ? netPayableAfterAdvance : balanceAmount
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-[#E2E8F0] dark:border-slate-800 font-extrabold">
                      <span className="text-[#172033] dark:text-white">
                        Balance Shown on Bill:
                      </span>
                      <span
                        className={`font-mono ${
                          balanceAmount === 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {balanceAmount === 0
                          ? '₹0 (PAID IN FULL)'
                          : formatINR(balanceAmount)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
                <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong>Automatic Customer Bill Sync:</strong> Saving marks the ride{' '}
                  <strong>COMPLETED</strong> in Supabase with your exact Extra KM &amp; Toll totals so the customer immediately sees the updated bill on{' '}
                  <strong>My Rides</strong>, and opens the official GST Invoice PDF for Download &amp; WhatsApp sharing.
                </div>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="mx-5 sm:mx-6 mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Action Bar */}
          <div className="px-5 sm:px-6 py-4 bg-[#F5F7FB] dark:bg-slate-950 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#64748B] dark:text-slate-400">
              Invoice <strong className="font-mono text-[#172033] dark:text-white">{invoiceNoPreview}</strong> · {actualTotalKm} KM · {formatINR(finalTotalFare)}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-[#64748B] hover:text-[#172033] dark:text-slate-300 bg-white dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-xl inline-flex items-center gap-2 cursor-pointer shadow-xs"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Completing & Publishing Bill...'
                    : 'Complete Ride & Publish Final Bill'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
