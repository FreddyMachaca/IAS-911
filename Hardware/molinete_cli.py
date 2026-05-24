import argparse
import json
import sys

from molinete_test import ZKTecoDevice


def emit(payload):
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["test", "open", "normal-open", "normal-close"])
    parser.add_argument("--ip", default="192.168.0.201")
    parser.add_argument("--port", type=int, default=14370)
    parser.add_argument("--timeout", type=int, default=4000)
    parser.add_argument("--password", default="")
    parser.add_argument("--seconds", type=int, default=5)
    args = parser.parse_args()

    device = ZKTecoDevice()
    connected = device.connect(ip_address=args.ip, port=args.port, timeout=args.timeout, password=args.password)
    if not connected:
        emit({"success": False, "message": "No se pudo conectar al molinete"})
        return 2

    try:
        if args.action == "test":
            success = device.test_device_communication()
        elif args.action == "open":
            success = device.control_device(operation_id=1, door_id=1, index=1, state=args.seconds)
        elif args.action == "normal-open":
            success = device.control_device(operation_id=4, door_id=1, index=1, state=1)
        else:
            success = device.control_device(operation_id=4, door_id=1, index=1, state=0)

        emit({"success": bool(success), "action": args.action})
        return 0 if success else 1
    finally:
        device.disconnect()


if __name__ == "__main__":
    sys.exit(main())