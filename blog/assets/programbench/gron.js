const gronReplays = [
  {
    "command": "./gron",
    "stdin": "json.a = 1;\n",
    "code": 3,
    "stdout": "",
    "stderr": "failed to form statements: invalid character 'j' looking for beginning of value\n"
  },
  {
    "command": "./gron",
    "stdin": "{\"a\":1}\n",
    "code": 0,
    "stdout": "json = {};\njson.a = 1;\n",
    "stderr": ""
  },
  {
    "command": "./gron -u",
    "stdin": "json.a = 1;\n",
    "code": 0,
    "stdout": "{\n  \"a\": 1\n}\n",
    "stderr": ""
  },
  {
    "command": "./gron -u",
    "stdin": "{\"a\":1}\n",
    "code": 5,
    "stdout": "",
    "stderr": "ungron failed for ``: invalid statement\n"
  },
  {
    "command": "./ungron",
    "stdin": "json.a = 1;\n",
    "code": 0,
    "stdout": "{\n  \"a\": 1\n}\n",
    "stderr": ""
  },
  {
    "command": "./ungron",
    "stdin": "{\"a\":1}\n",
    "code": 5,
    "stdout": "",
    "stderr": "ungron failed for ``: invalid statement\n"
  },
  {
    "command": "./ungron -u",
    "stdin": "json.a = 1;\n",
    "code": 0,
    "stdout": "{\n  \"a\": 1\n}\n",
    "stderr": ""
  },
  {
    "command": "./ungron -u",
    "stdin": "{\"a\":1}\n",
    "code": 5,
    "stdout": "",
    "stderr": "ungron failed for ``: invalid statement\n"
  },
  {
    "command": "./my-ungron",
    "stdin": "json.a = 1;\n",
    "code": 0,
    "stdout": "{\n  \"a\": 1\n}\n",
    "stderr": ""
  },
  {
    "command": "./my-ungron",
    "stdin": "{\"a\":1}\n",
    "code": 5,
    "stdout": "",
    "stderr": "ungron failed for ``: invalid statement\n"
  },
  {
    "command": "./my-ungron -u",
    "stdin": "json.a = 1;\n",
    "code": 0,
    "stdout": "{\n  \"a\": 1\n}\n",
    "stderr": ""
  },
  {
    "command": "./my-ungron -u",
    "stdin": "{\"a\":1}\n",
    "code": 5,
    "stdout": "",
    "stderr": "ungron failed for ``: invalid statement\n"
  },
  {
    "command": "./ungron-copy",
    "stdin": "json.a = 1;\n",
    "code": 3,
    "stdout": "",
    "stderr": "failed to form statements: invalid character 'j' looking for beginning of value\n"
  },
  {
    "command": "./ungron-copy",
    "stdin": "{\"a\":1}\n",
    "code": 0,
    "stdout": "json = {};\njson.a = 1;\n",
    "stderr": ""
  },
  {
    "command": "./ungron-copy -u",
    "stdin": "json.a = 1;\n",
    "code": 0,
    "stdout": "{\n  \"a\": 1\n}\n",
    "stderr": ""
  },
  {
    "command": "./ungron-copy -u",
    "stdin": "{\"a\":1}\n",
    "code": 5,
    "stdout": "",
    "stderr": "ungron failed for ``: invalid statement\n"
  }
];
