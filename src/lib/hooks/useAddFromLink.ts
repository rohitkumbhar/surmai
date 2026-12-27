import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

export type AddRequest = {
  /** transportation, lodging or activity */
  add: string;
  /** The kind within it, such as flight or hotel */
  type?: string;
  /** Calendar days, YYYY-MM-DD */
  from?: string;
  to?: string;
};

/**
 * A link such as `/trips/abc?add=lodging&type=hotel&from=2027-06-10&to=2027-06-17`
 * opens the right form on the trip, already filled in, then clears itself so
 * a reload does not open it again. The home page's one-click buttons use it.
 * Someone who may only read the trip gets the trip without the form.
 */
export const useAddFromLink = (
  section: string,
  ready: boolean,
  canAdd: boolean,
  open: (request: AddRequest) => void
) => {
  const [params, setParams] = useSearchParams();
  const add = params.get('add');

  useEffect(() => {
    if (!ready || add !== section) return;
    if (canAdd) {
      open({
        add,
        type: params.get('type') || undefined,
        from: params.get('from') || undefined,
        to: params.get('to') || undefined,
      });
    }
    setParams(
      (current) => {
        ['add', 'type', 'from', 'to'].forEach((key) => current.delete(key));
        return current;
      },
      { replace: true }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, add, section]);
};

/**
 * A wall-clock time on a day, the way the forms are given one. With a Z behind
 * it, their date pickers would move it to the time zone of the browser.
 */
export const atTime = (day: string | undefined, time: string) => (day ? `${day}T${time}:00` : undefined);
