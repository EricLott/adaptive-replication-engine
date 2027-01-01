import importlib.util
for name in ['numpy','scipy','pandas','rpy2']:
    print(name, bool(importlib.util.find_spec(name)))
