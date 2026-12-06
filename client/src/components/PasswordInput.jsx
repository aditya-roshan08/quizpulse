// Reusable Password Input with Show/Hide Toggle
// Used in Login and Register pages
import { useState, useRef, useEffect, forwardRef } from 'react';
import { Eye, EyeOff } from 'lucide-react';

const PasswordInput = forwardRef(function PasswordInput({
  id,
  name,
  value,
  onChange,
  placeholder,
  required,
  disabled,
  autoComplete = 'current-password',
  label,
  ...rest
}, ref) {
  const [showPassword, setShowPassword] = useState(false);
  const inputRef = useRef(null);
  const toggleRef = useRef(null);

  // Reset to hidden when component unmounts (page left)
  useEffect(() => {
    return () => {
      setShowPassword(false);
    };
  }, []);

  const handleToggle = (e) => {
    e.preventDefault(); // Prevent form submission
    setShowPassword(prev => !prev);
    // Return focus to input after toggle
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault(); // Prevent form submission
      handleToggle(e);
    }
  };

  // Forward ref to the input element
  useEffect(() => {
    if (ref) {
      ref.current = inputRef.current;
    }
  }, [ref]);

  return (
    <div className="form-group password-input-wrapper">
      {label && <label htmlFor={id} className="label">{label}</label>}
      <div className="password-input-container">
        <input
          ref={inputRef}
          type={showPassword ? 'text' : 'password'}
          id={id}
          name={name}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          autoComplete={autoComplete}
          className="input password-input"
          aria-describedby={`${id}-toggle`}
        />
        <button
          ref={toggleRef}
          type="button"
          className="password-toggle"
          onClick={handleToggle}
          onKeyDown={handleKeyDown}
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          aria-pressed={showPassword}
          aria-controls={id}
          id={`${id}-toggle`}
          disabled={disabled}
          tabIndex={disabled ? -1 : 0}
        >
          {showPassword ? (
            <EyeOff className="icon-sm" aria-hidden="true" />
          ) : (
            <Eye className="icon-sm" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
});

PasswordInput.displayName = 'PasswordInput';

export default PasswordInput;