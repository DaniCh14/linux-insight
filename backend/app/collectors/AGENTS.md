# Linux collector instructions

- Keep collectors callable without a web server, database or model SDK. Expose measured values, units, timestamps and explicit availability to callers.
- Prefer psutil for common metrics and documented Linux interfaces for device-specific data. Discover devices and sensor labels dynamically. Avoid fixed hwmon numbers, disk names and interface names.
- Use bytes, bytes per second, degrees Celsius and clearly defined percentages. Document CPU normalization for process measurements.
- Calculate rates from counter deltas and elapsed monotonic time. Handle first samples, counter resets, disappearing interfaces and nonpositive intervals. Keep waiting and retry scheduling outside the collector.
- Treat missing hardware, permission denial and processes exiting mid-read as expected cases. Preserve valid readings and distinguish an unavailable value from a measured zero.
- Test deterministic cases using controlled inputs. Cross-check real readings as an ordinary Linux user with matching units and intervals. Avoid assertions tied to a specific laptop or instantaneous utilization.
