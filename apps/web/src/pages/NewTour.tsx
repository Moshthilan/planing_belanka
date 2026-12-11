import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Api } from '../api';
import { Modal, useSaveWithOverride } from '../components/ui';
import { TourForm, tourToInput } from './TourForm';

/** Quick capture: name, people and dates. The plan is filled in later. */
export function NewTourModal({ onClose, startDate }: { onClose: () => void; startDate?: string }) {
  const save = useSaveWithOverride();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const initial = tourToInput();
  if (startDate) initial.startDate = startDate;

  return (
    <Modal title="New tour" onClose={onClose}>
      <p className="muted">Just the basics for now. You can fill in the plan later.</p>
      <TourForm
        compact
        initial={initial}
        submitLabel="Create tour"
        onCancel={onClose}
        onSubmit={async (v) => {
          const tour = await save((override) =>
            Api.createTour({ clientName: v.clientName, pax: v.pax, startDate: v.startDate, endDate: v.endDate, status: v.status }, override),
          );
          if (!tour) return;
          await qc.invalidateQueries();
          onClose();
          navigate(`/tours/${tour.id}`);
        }}
      />
    </Modal>
  );
}
