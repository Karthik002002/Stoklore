"""Runs one strategy for one day inside the playground's sandbox. Its clock and every Dhan call go
through stdin/stdout to runner.py, which owns the market; the strategy's own code is unchanged.

Started as: python _host/host.py <IST midnight>   (cwd = the folder holding main.py)

Lines out: {"at": t} asleep until t; {"at": t, "call": [method, path, body]}; {"log": text}; {"end": error or null}.
One line back for each "at": {} or {"reply": [status, json]}."""
import io
import json
import os
import sys

sys.path[:0] = [os.getcwd(), os.path.dirname(os.path.abspath(__file__))]
import playground_runner as pr  # noqa: E402 - replaces this process's clock and requests

pipe_in, pipe_out = sys.stdin, sys.stdout


def send(msg):
    pipe_out.write(json.dumps(msg) + "\n")
    pipe_out.flush()


def ask(msg):
    send({"at": pr.clock[0] + pr.IST, **msg})
    line = pipe_in.readline()
    if not line:
        os._exit(0)  # the runner went away
    return json.loads(line)


class Dhan:
    """What playground_runner calls: square_off() after each sleep, reply() for each request."""

    def square_off(self):
        ask({})

    def reply(self, method, path, body):
        return ask({"call": [method, path, body]})["reply"]


class Log(io.TextIOBase):
    def write(self, text):
        if text:
            send({"log": text})
        return len(text)


def main():
    folder, day = os.getcwd(), int(sys.argv[1])
    pr.clock[0], pr.dhan = day + pr.START - pr.IST, Dhan()
    sys.stdout = sys.stderr = Log()
    error = None
    try:
        exec(compile(open("main.py").read(), "main.py", "exec"), {"__name__": "__main__", "__file__": "main.py"})
    except pr.DayOver:
        pass
    except SystemExit as e:
        if e.code not in (None, 0):
            print(f"\n[exit] {e.code}")
    except BaseException as e:  # noqa: BLE001 - the strategy's own error, shown to the user
        error = pr.where(e, folder)
    send({"end": error})


if __name__ == "__main__":
    main()
