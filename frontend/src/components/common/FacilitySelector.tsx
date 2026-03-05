/**
 * Facility Selector Component
 *
 * Dropdown to switch between facilities for users with multiple facility access.
 * Used in ModuleLanding header to change facility context.
 *
 * When facility changes, LicenseContext refetches licenses for the new facility.
 *
 * @module components/FacilitySelector
 */

import React, { useState, useRef, useEffect } from 'react';
import { Building2, ChevronDown, Check } from 'lucide-react';
import styles from './FacilitySelector.module.css';

interface FacilitySelectorProps {
  /** Current facility ID */
  currentFacilityId: number | string | null;

  /** List of available facility IDs */
  availableFacilities: (number | string)[];

  /** Callback when facility is selected */
  onFacilityChange: (facilityId: number | null) => void;

  /** Optional facility names map (ID -> Name) */
  facilityNames?: Record<string | number, string>;
}

/**
 * FacilitySelector Component
 */
export const FacilitySelector: React.FC<FacilitySelectorProps> = ({
  currentFacilityId,
  availableFacilities,
  onFacilityChange,
  facilityNames = {},
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Don't render if user has no facilities or only one
  if (!availableFacilities || availableFacilities.length <= 1) {
    return null;
  }

  const getFacilityLabel = (facilityId: number | string | null): string => {
    if (facilityId === null) return 'All Facilities';
    if (facilityNames[facilityId]) return facilityNames[facilityId];
    return `Facility ${facilityId}`;
  };

  const handleSelect = (facilityId: number | string | null) => {
    const numericId = facilityId === null ? null : Number(facilityId);
    onFacilityChange(numericId);
    setIsOpen(false);
  };

  return (
    <div className={styles.container} ref={dropdownRef}>
      <button
        className={styles.trigger}
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
      >
        <Building2 size={16} className={styles.icon} />
        <span className={styles.label}>{getFacilityLabel(currentFacilityId)}</span>
        <ChevronDown size={16} className={`${styles.chevron} ${isOpen ? styles.open : ''}`} />
      </button>

      {isOpen && (
        <div className={styles.dropdown} role="listbox">
          {/* All Facilities option (org-wide) */}
          <button
            className={`${styles.option} ${currentFacilityId === null ? styles.selected : ''}`}
            onClick={() => handleSelect(null)}
            role="option"
            aria-selected={currentFacilityId === null}
          >
            <span>All Facilities</span>
            {currentFacilityId === null && <Check size={16} className={styles.checkIcon} />}
          </button>

          <div className={styles.divider} />

          {/* Individual facilities */}
          {availableFacilities.map((facilityId) => (
            <button
              key={facilityId}
              className={`${styles.option} ${String(currentFacilityId) === String(facilityId) ? styles.selected : ''}`}
              onClick={() => handleSelect(facilityId)}
              role="option"
              aria-selected={String(currentFacilityId) === String(facilityId)}
            >
              <span>{getFacilityLabel(facilityId)}</span>
              {String(currentFacilityId) === String(facilityId) && (
                <Check size={16} className={styles.checkIcon} />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
