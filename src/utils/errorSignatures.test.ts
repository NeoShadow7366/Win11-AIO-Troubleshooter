import { describe, expect, it } from "vitest";
import {
  matchBugCheckInsight,
  matchDriverProblemInsight,
  matchErrorQueryOffline,
  matchEventInsight,
  normalizeHexCode,
} from "./errorSignatures";

describe("errorSignatures", () => {
  describe("normalizeHexCode & matchBugCheckInsight", () => {
    it("normalizes short, padded, and bare hex codes while rejecting invalid inputs", () => {
      expect(normalizeHexCode("0x116")).toBe(0x116);
      expect(normalizeHexCode("0x00000124")).toBe(0x124);
      expect(normalizeHexCode("  0X0000009F ")).toBe(0x9f);
      expect(normalizeHexCode("9f")).toBe(0x9f);
      expect(normalizeHexCode("ef")).toBe(0xef);
      expect(normalizeHexCode("124")).toBeNull();
      expect(normalizeHexCode("")).toBeNull();
      expect(normalizeHexCode("not-a-hex")).toBeNull();
    });

    it("matches short hex BugCheck code (0x116 -> VIDEO_TDR_FAILURE)", () => {
      const insight = matchBugCheckInsight("0x116");
      expect(insight).not.toBeNull();
      expect(insight?.code).toBe("0x00000116");
      expect(insight?.name).toBe("VIDEO_TDR_FAILURE");
      expect(insight?.category).toBe("GPU / Display");
      expect(insight?.classification).toBe("critical");
      expect(insight?.is_safe_to_ignore).toBe(false);
      expect(insight?.solutions.length).toBeGreaterThan(0);
    });

    it("matches padded hex BugCheck code (0x00000124 -> WHEA_UNCORRECTABLE_ERROR)", () => {
      const insight = matchBugCheckInsight("0x00000124");
      expect(insight).not.toBeNull();
      expect(insight?.code).toBe("0x00000124");
      expect(insight?.name).toBe("WHEA_UNCORRECTABLE_ERROR");
      expect(insight?.category).toBe("Hardware / WHEA");
      expect(insight?.classification).toBe("critical");
      expect(insight?.is_safe_to_ignore).toBe(false);
    });

    it("matches bare hex BugCheck code (9f -> DRIVER_POWER_STATE_FAILURE)", () => {
      const insight = matchBugCheckInsight("9f");
      expect(insight).not.toBeNull();
      expect(insight?.code).toBe("0x0000009F");
      expect(insight?.name).toBe("DRIVER_POWER_STATE_FAILURE");
      expect(insight?.classification).toBe("critical");
    });

    it("returns null for unknown or malformed BugCheck codes", () => {
      expect(matchBugCheckInsight("0x999999")).toBeNull();
      expect(matchBugCheckInsight("0xdeadbeef")).toBeNull();
      expect(matchBugCheckInsight("unknown")).toBeNull();
    });
  });

  describe("matchDriverProblemInsight", () => {
    const baseDriver = {
      name: "nvlddmkm",
      device_name: "NVIDIA GeForce RTX 4080",
      problem_code: null as number | null,
      pnp_problem_code: null as number | null,
      is_signed: true,
      has_problem: true,
    };

    it("matches Code 10, Code 28, Code 43, and Code 52 (unsigned) as error insights", () => {
      const c10 = matchDriverProblemInsight({ ...baseDriver, problem_code: 10 });
      expect(c10?.code).toBe("Code 10");
      expect(c10?.name).toBe("CM_PROB_FAILED_START (Code 10)");
      expect(c10?.classification).toBe("error");
      expect(c10?.plain_explanation).toContain("NVIDIA GeForce RTX 4080");

      const c28 = matchDriverProblemInsight({ ...baseDriver, problem_code: 28 });
      expect(c28?.code).toBe("Code 28");
      expect(c28?.name).toBe("CM_PROB_FAILED_INSTALL (Code 28)");
      expect(c28?.classification).toBe("error");

      const c43 = matchDriverProblemInsight({ ...baseDriver, problem_code: 43 });
      expect(c43?.code).toBe("Code 43");
      expect(c43?.name).toBe("CM_PROB_FAILED_POST_START (Code 43)");
      expect(c43?.classification).toBe("error");

      const c52 = matchDriverProblemInsight({
        ...baseDriver,
        problem_code: null,
        pnp_problem_code: 52,
        is_signed: false,
      });
      expect(c52?.code).toBe("Code 52");
      expect(c52?.name).toBe("CM_PROB_UNSIGNED_DRIVER (Code 52)");
      expect(c52?.classification).toBe("error");
      expect(c52?.is_safe_to_ignore).toBe(false);
    });

    it("classifies Code 22 (manually disabled device) as a warning", () => {
      const c22 = matchDriverProblemInsight({ ...baseDriver, problem_code: 22 });
      expect(c22).not.toBeNull();
      expect(c22?.code).toBe("Code 22");
      expect(c22?.name).toBe("CM_PROB_DISABLED (Code 22)");
      expect(c22?.classification).toBe("warning");
      expect(c22?.is_safe_to_ignore).toBe(false);
    });

    it("falls back to a generic warning insight when has_problem is true without a known code", () => {
      const generic = matchDriverProblemInsight({
        ...baseDriver,
        problem_code: null,
        pnp_problem_code: null,
        has_problem: true,
      });
      expect(generic).not.toBeNull();
      expect(generic?.code).toBe("PNP_ERR");
      expect(generic?.name).toBe("Device Driver Problem Detected");
      expect(generic?.classification).toBe("warning");
      expect(generic?.confidence).toBe("Medium");

      const unknownNumeric = matchDriverProblemInsight({
        ...baseDriver,
        problem_code: 99,
        has_problem: true,
      });
      expect(unknownNumeric?.code).toBe("Code 99");
      expect(unknownNumeric?.classification).toBe("warning");
    });

    it("returns null for healthy drivers", () => {
      const healthy = matchDriverProblemInsight({
        ...baseDriver,
        problem_code: null,
        pnp_problem_code: null,
        has_problem: false,
      });
      expect(healthy).toBeNull();
    });
  });

  describe("matchEventInsight", () => {
    it("classifies DistributedCOM 10016, Kernel-EventTracing 2, and Security-SPP 16384 as benign OS noise", () => {
      const dcom = matchEventInsight({
        source: "Microsoft-Windows-DistributedCOM",
        event_id: 10016,
        level: "Warning",
        message: "The application-specific permission settings do not grant Local Activation permission.",
      });
      expect(dcom?.classification).toBe("benign_noise");
      expect(dcom?.is_safe_to_ignore).toBe(true);
      expect(dcom?.solutions).toEqual([]);

      const etw = matchEventInsight({
        source: "Microsoft-Windows-Kernel-EventTracing",
        event_id: 2,
        level: "Error",
        message: "Session failed to start.",
      });
      expect(etw?.classification).toBe("benign_noise");
      expect(etw?.is_safe_to_ignore).toBe(true);
      expect(etw?.solutions).toEqual([]);

      const spp = matchEventInsight({
        source: "Microsoft-Windows-Security-SPP",
        event_id: 16384,
        level: "Information",
        message: "Successfully scheduled Software Protection service for re-start.",
      });
      expect(spp?.classification).toBe("benign_noise");
      expect(spp?.is_safe_to_ignore).toBe(true);
      expect(spp?.solutions).toEqual([]);
    });

    it("matches Kernel-Power 41, EventLog 6008, and Display 4101 (TDR)", () => {
      const kp41 = matchEventInsight({
        source: "Microsoft-Windows-Kernel-Power",
        event_id: 41,
        level: "Critical",
        message: "The system has rebooted without cleanly shutting down first.",
      });
      expect(kp41?.code).toBe("Event 41 (Kernel-Power)");
      expect(kp41?.classification).toBe("critical");
      expect(kp41?.is_safe_to_ignore).toBe(false);

      const evt6008 = matchEventInsight({
        source: "EventLog",
        event_id: 6008,
        level: "Error",
        message: "The previous system shutdown was unexpected.",
      });
      expect(evt6008?.code).toBe("Event 6008 (EventLog)");
      expect(evt6008?.classification).toBe("error");
      expect(evt6008?.is_safe_to_ignore).toBe(false);

      const tdr4101 = matchEventInsight({
        source: "Display",
        event_id: 4101,
        level: "Warning",
        message: "Display driver nvlddmkm stopped responding and has successfully recovered.",
      });
      expect(tdr4101?.code).toBe("Event 4101 (Display TDR)");
      expect(tdr4101?.category).toBe("GPU / Display");
      expect(tdr4101?.classification).toBe("error");
      expect(tdr4101?.is_safe_to_ignore).toBe(false);
    });

    it("distinguishes fatal WHEA-Logger Event 18 from corrected WHEA-Logger Event 17", () => {
      const whea18 = matchEventInsight({
        source: "Microsoft-Windows-WHEA-Logger",
        event_id: 18,
        level: "Error",
        message: "A fatal hardware error has occurred. Reported by component: Processor Core.",
      });
      expect(whea18?.code).toBe("Event 18 (WHEA-Logger)");
      expect(whea18?.classification).toBe("critical");
      expect(whea18?.name).toContain("Fatal Hardware Error");

      const whea17 = matchEventInsight({
        source: "Microsoft-Windows-WHEA-Logger",
        event_id: 17,
        level: "Warning",
        message: "A corrected hardware error has occurred. Component: PCI Express Root Port.",
      });
      expect(whea17?.code).toBe("Event 17 (WHEA-Logger)");
      expect(whea17?.classification).toBe("warning");
      expect(whea17?.name).toContain("Corrected PCIe");
    });

    it("matches Disk Event 7 (bad block), Disk Event 153 (I/O timeout), and NTFS Event 55", () => {
      const disk7 = matchEventInsight({
        source: "disk",
        event_id: 7,
        level: "Error",
        message: "The device, \\Device\\Harddisk0\\DR0, has a bad block.",
      });
      expect(disk7?.code).toBe("Event 7 (Disk I/O)");
      expect(disk7?.name).toBe("Bad Disk Block Detected");
      expect(disk7?.classification).toBe("critical");

      const disk153 = matchEventInsight({
        source: "stornvme",
        event_id: 153,
        level: "Warning",
        message: "The IO operation at logical block address was retried.",
      });
      expect(disk153?.code).toBe("Event 153 (Disk I/O)");
      expect(disk153?.name).toBe("Storage Controller I/O Timeout or Retry");
      expect(disk153?.classification).toBe("error");

      const ntfs55 = matchEventInsight({
        source: "Ntfs",
        event_id: 55,
        level: "Error",
        message: "A corruption was discovered in the file system structure on volume C:.",
      });
      expect(ntfs55?.code).toBe("Event 55 (NTFS)");
      expect(ntfs55?.name).toBe("NTFS File System Structure Corruption");
      expect(ntfs55?.classification).toBe("critical");
    });

    it("matches Application Error 1000 with embedded 0xc0000005, SCM 7031, DNS 1014, and WindowsUpdateClient 20 with 0x80070005", () => {
      const app1000 = matchEventInsight({
        source: "Application Error",
        event_id: 1000,
        level: "Error",
        message: "Faulting application name: game.exe, Exception code: 0xc0000005",
      });
      expect(app1000?.code).toBe("Event 1000 (0xc0000005)");
      expect(app1000?.name).toBe("STATUS_ACCESS_VIOLATION");
      expect(app1000?.classification).toBe("error");

      const scm7031 = matchEventInsight({
        source: "Service Control Manager",
        event_id: 7031,
        level: "Error",
        message: "The Print Spooler service terminated unexpectedly.",
      });
      expect(scm7031?.code).toBe("Event 7031 (SCM)");
      expect(scm7031?.name).toBe("Windows Service Terminated Unexpectedly");
      expect(scm7031?.classification).toBe("error");

      const dns1014 = matchEventInsight({
        source: "DNS Client Events",
        event_id: 1014,
        level: "Warning",
        message: "Name resolution for the name example.com timed out.",
      });
      expect(dns1014?.code).toBe("Event 1014 (DNS Timeout)");
      expect(dns1014?.name).toBe("DNS Name Resolution Timed Out");
      expect(dns1014?.classification).toBe("warning");

      const wu20 = matchEventInsight({
        source: "Microsoft-Windows-WindowsUpdateClient",
        event_id: 20,
        level: "Error",
        message: "Installation Failure: Windows failed to install update with error 0x80070005.",
      });
      expect(wu20?.code).toBe("Update Error 0x80070005");
      expect(wu20?.name).toBe("E_ACCESSDENIED (Access Denied)");
      expect(wu20?.classification).toBe("error");
    });
  });

  describe("matchErrorQueryOffline", () => {
    it("resolves BugCheck names, HRESULTs, Device Manager codes, Event IDs, and driver filenames", () => {
      const byBugCheckName = matchErrorQueryOffline("VIDEO_TDR_FAILURE");
      expect(byBugCheckName?.code).toBe("0x00000116");
      expect(byBugCheckName?.name).toBe("VIDEO_TDR_FAILURE");

      const byHresult = matchErrorQueryOffline("0x800f081f");
      expect(byHresult?.code).toBe("0x800F081F");
      expect(byHresult?.name).toBe("CBS_E_SOURCE_MISSING");

      const byDeviceCode = matchErrorQueryOffline("Code 43");
      expect(byDeviceCode?.code).toBe("Code 43");
      expect(byDeviceCode?.name).toBe("CM_PROB_FAILED_POST_START (Code 43)");

      const byEvent = matchErrorQueryOffline("Event 10016");
      expect(byEvent?.code).toBe("Event 10016 (DCOM)");
      expect(byEvent?.classification).toBe("benign_noise");
      expect(byEvent?.is_safe_to_ignore).toBe(true);

      const byDriverModule = matchErrorQueryOffline("nvlddmkm.sys");
      expect(byDriverModule?.code).toBe("Event 4101 (Display TDR)");
      expect(byDriverModule?.category).toBe("GPU / Display");

      expect(matchErrorQueryOffline("   ")).toBeNull();
      expect(matchErrorQueryOffline("nonexistent_diagnostic_token")).toBeNull();
    });
  });
});
